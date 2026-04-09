import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { captureGitSnapshot, listCommittedPathsSince, matchesSourcePath, normalizeSourcePaths } from "./git.js";
import { suggestInitialEntries } from "./init.js";
import { detectRepoName, ensureDocuDirectory, findRepoRoot, getDatabasePath } from "./repo.js";
import { renderPackMarkdown, renderStackMarkdown } from "./render.js";
import type {
  CreateEntryInput,
  DocuEntry,
  DocuPack,
  DocuStack,
  DocuStackItem,
  DocuStackItemReason,
  DocuRepo,
  DocuRun,
  EndRunInput,
  EntrySourceKind,
  EntryStaleReason,
  EntryTier,
  EntryTrustStatus,
  EntryType,
  ExportOptions,
  GeneratePackOptions,
  GenerateStackOptions,
  InitMode,
  InitResult,
  InitSuggestion,
  StartRunInput
} from "./types.js";

type EntryRow = {
  id: string;
  repo_id: number;
  run_id: string | null;
  task_id: string | null;
  type: EntryType;
  title: string;
  summary: string;
  body: string | null;
  tags: string;
  tier: EntryTier;
  pinned: number;
  promoted: number;
  source: string;
  source_kind: EntrySourceKind | null;
  source_paths: string | null;
  git_head: string | null;
  git_base_dirty_paths: string | null;
  trust_status: EntryTrustStatus | null;
  stale_reason: EntryStaleReason | null;
  last_validated_at: string | null;
  created_at: string;
  updated_at: string;
};

type RunRow = {
  id: string;
  repo_id: number;
  title: string;
  task: string | null;
  status: "active" | "completed";
  summary: string | null;
  body: string | null;
  notable_details: string;
  tags: string;
  source: string;
  git_head: string | null;
  git_base_dirty_paths: string | null;
  git_changed_paths: string | null;
  started_at: string;
  ended_at: string | null;
};

const ALL_ENTRY_TYPES = new Set<EntryType>([
  "project_fact",
  "run_summary",
  "decision",
  "task_note",
  "handoff",
  "pin"
]);

const ALL_TIERS = new Set<EntryTier>(["hot", "warm", "cold"]);
const STACK_REASON_ORDER: DocuStackItemReason[] = [
  "pinned",
  "active-run",
  "task-match",
  "promoted",
  "recent-handoff",
  "recent-run",
  "supporting"
];
const STACK_PINNED_FACT_LIMIT = 3;
const FRESH_ENTRY_TRUST_STATUS: EntryTrustStatus = "fresh";

type RankingContext = {
  task: string | null;
  queryTerms: string[];
  activeRun: DocuRun | null;
  activeRunTerms: string[];
};

type EntryTrustEvaluationContext = {
  currentHead: string | null;
  currentDirtyPaths: string[];
  committedPathsByHead: Map<string, string[]>;
};

type RankedEntry = {
  entry: DocuEntry;
  score: number;
  reasons: DocuStackItemReason[];
};

function nowIso(): string {
  return new Date().toISOString();
}

function toJson(value: string[]): string {
  return JSON.stringify(value);
}

function parseJsonArray(raw: unknown): string[] {
  if (typeof raw !== "string" || raw.length === 0) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function cleanTags(tags: string[] | undefined): string[] {
  return [...new Set((tags ?? []).map((tag) => tag.trim()).filter(Boolean))];
}

function daysOld(isoTimestamp: string): number {
  return Math.max(0, Date.now() - Date.parse(isoTimestamp)) / (1000 * 60 * 60 * 24);
}

function tokenize(text: string | undefined): string[] {
  if (!text) {
    return [];
  }

  return [...new Set(text.toLowerCase().split(/[^a-z0-9_]+/).filter((part) => part.length >= 3))];
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function includesTerm(haystack: string, term: string): boolean {
  return haystack.toLowerCase().includes(term);
}

function inferSourceKind(
  source: string | undefined,
  explicitSourceKind: EntrySourceKind | undefined,
  runId: string | null | undefined,
  type: EntryType
): EntrySourceKind {
  if (explicitSourceKind) {
    return explicitSourceKind;
  }

  if (type === "run_summary" || runId) {
    return "run";
  }

  if (source?.startsWith("init")) {
    return "init";
  }

  if (source === "manual" || source === "human" || source === "ai") {
    return "manual";
  }

  return "derived";
}

function defaultTrustStatus(value: EntryTrustStatus | undefined): EntryTrustStatus {
  return value ?? FRESH_ENTRY_TRUST_STATUS;
}

function subtractPaths(paths: string[], excludedPaths: string[]): string[] {
  const excluded = new Set(excludedPaths);
  return paths.filter((path) => !excluded.has(path));
}

function trustPenalty(entry: DocuEntry): number {
  if (entry.trustStatus === "stale_full") {
    return -200;
  }

  if (entry.trustStatus === "stale_partial") {
    return -60;
  }

  return 0;
}

function staleSeverityForEntry(entry: DocuEntry): EntryTrustStatus {
  if (entry.type === "run_summary" || entry.type === "task_note" || entry.sourceKind === "run") {
    return "stale_full";
  }

  return "stale_partial";
}

function evaluateEntryTrust(
  entry: DocuEntry,
  currentDirtyPaths: string[],
  committedPaths: string[]
): DocuEntry {
  if (entry.sourcePaths.length === 0) {
    return entry;
  }

  const newDirtyPaths = subtractPaths(currentDirtyPaths, entry.gitBaseDirtyPaths);
  const changedSourcePath = [...committedPaths, ...newDirtyPaths].find((changedPath) =>
    entry.sourcePaths.some((sourcePath) => matchesSourcePath(changedPath, sourcePath))
  );

  if (!changedSourcePath) {
    return entry;
  }

  return {
    ...entry,
    trustStatus: staleSeverityForEntry(entry),
    staleReason: "git_changed_source_path"
  };
}

function buildRankingContext(task: string | undefined, activeRun: DocuRun | null): RankingContext {
  const explicitTask = task?.trim() ?? null;
  const activeRunTerms = uniqueStrings([
    ...tokenize(activeRun?.task ?? undefined),
    ...tokenize(activeRun?.tags.join(" "))
  ]);

  return {
    task: explicitTask ?? activeRun?.task ?? null,
    queryTerms: uniqueStrings([...(explicitTask ? tokenize(explicitTask) : []), ...activeRunTerms]),
    activeRun,
    activeRunTerms
  };
}

function stackReasonOrder(reason: DocuStackItemReason): number {
  return STACK_REASON_ORDER.indexOf(reason);
}

function orderReasons(reasons: Iterable<DocuStackItemReason>): DocuStackItemReason[] {
  return [...reasons].sort((left, right) => stackReasonOrder(left) - stackReasonOrder(right));
}

function scoreEntry(entry: DocuEntry, context: RankingContext): RankedEntry {
  const reasons = new Set<DocuStackItemReason>();
  const tierScore = entry.tier === "hot" ? 50 : entry.tier === "warm" ? 20 : -40;
  const typeScore =
    entry.type === "handoff"
      ? 34
      : entry.type === "decision"
        ? 30
        : entry.type === "project_fact"
          ? 22
          : entry.type === "pin"
            ? 20
            : entry.type === "run_summary"
        ? 18
        : 14;
  const flagScore = (entry.pinned ? 100 : 0) + (entry.promoted ? 70 : 0);
  const recencyScore = Math.max(0, 30 - daysOld(entry.updatedAt));
  const searchText = [entry.title, entry.summary, entry.body ?? "", entry.tags.join(" ")].join(" ");
  const overlapScore = context.queryTerms.reduce(
    (score, term) => score + (includesTerm(searchText, term) ? 18 : 0),
    0
  );
  const activeRunScore = context.activeRun && entry.runId === context.activeRun.id ? 90 : 0;
  const activeRunTagScore =
    context.activeRun && context.activeRun.tags.length > 0
      ? context.activeRun.tags.reduce((score, tag) => score + (entry.tags.includes(tag) ? 10 : 0), 0)
      : 0;
  const layoutPenalty =
    entry.tags.includes("layout") || entry.tags.includes("filesystem")
      ? context.queryTerms.length === 0 ||
        context.queryTerms.some((term) => ["file", "layout", "repo", "tree", "path"].includes(term))
        ? 0
        : -24
      : 0;

  if (entry.pinned) {
    reasons.add("pinned");
  }

  if (entry.promoted) {
    reasons.add("promoted");
  }

  if (activeRunScore > 0) {
    reasons.add("active-run");
  }

  if (overlapScore > 0 || activeRunTagScore > 0) {
    reasons.add("task-match");
  }

  if (entry.type === "handoff" && recencyScore > 0) {
    reasons.add("recent-handoff");
  }

  if (entry.type === "run_summary" && recencyScore > 0) {
    reasons.add("recent-run");
  }

  if (reasons.size === 0) {
    reasons.add("supporting");
  }

  return {
    entry,
    score:
      tierScore +
      typeScore +
      flagScore +
      recencyScore +
      overlapScore +
      activeRunScore +
      activeRunTagScore +
      layoutPenalty +
      trustPenalty(entry),
    reasons: orderReasons(reasons)
  };
}

function sortByScore(entries: DocuEntry[], context: RankingContext): RankedEntry[] {
  return [...entries]
    .map((entry) => scoreEntry(entry, context))
    .sort((left, right) => right.score - left.score);
}

function pickTop(
  rankedEntries: RankedEntry[],
  maxItems: number,
  predicate: (entry: DocuEntry) => boolean,
  excludedIds?: Set<string>
): DocuEntry[] {
  return rankedEntries
    .filter((rankedEntry) => predicate(rankedEntry.entry) && !excludedIds?.has(rankedEntry.entry.id))
    .slice(0, maxItems)
    .map((rankedEntry) => rankedEntry.entry);
}

function isDefaultRetrievalCandidate(entry: DocuEntry): boolean {
  if (entry.trustStatus !== "stale_full") {
    return true;
  }

  return entry.pinned && entry.type === "project_fact";
}

function selectStackEntries(rankedEntries: RankedEntry[], limit: number): RankedEntry[] {
  const reservedCandidates = [
    rankedEntries.find((rankedEntry) => rankedEntry.entry.type === "handoff"),
    rankedEntries.find((rankedEntry) => rankedEntry.entry.type === "decision" && rankedEntry.entry.promoted)
  ].filter((rankedEntry): rankedEntry is RankedEntry => Boolean(rankedEntry));

  if (limit <= reservedCandidates.length + 1) {
    return rankedEntries.slice(0, limit);
  }

  const selectedIds = new Set<string>();
  const selected: RankedEntry[] = [];
  const pinnedBudget = Math.max(0, limit - reservedCandidates.length);
  const pinnedFacts = rankedEntries.filter(
    (rankedEntry) =>
      !selectedIds.has(rankedEntry.entry.id) &&
      rankedEntry.entry.pinned &&
      (rankedEntry.entry.type === "project_fact" || rankedEntry.entry.type === "pin")
  );

  for (const rankedEntry of pinnedFacts.slice(0, Math.min(STACK_PINNED_FACT_LIMIT, pinnedBudget))) {
    selected.push(rankedEntry);
    selectedIds.add(rankedEntry.entry.id);
  }

  for (const rankedEntry of reservedCandidates) {
    if (selected.length >= limit || selectedIds.has(rankedEntry.entry.id)) {
      continue;
    }

    selected.push(rankedEntry);
    selectedIds.add(rankedEntry.entry.id);
  }

  for (const rankedEntry of rankedEntries) {
    if (selected.length >= limit) {
      break;
    }

    if (selectedIds.has(rankedEntry.entry.id)) {
      continue;
    }

    selected.push(rankedEntry);
    selectedIds.add(rankedEntry.entry.id);
  }

  return [...selected].sort((left, right) => right.score - left.score).slice(0, limit);
}

function mapEntry(row: EntryRow): DocuEntry {
  return {
    id: row.id,
    repoId: row.repo_id,
    runId: row.run_id,
    taskId: row.task_id,
    type: row.type,
    title: row.title,
    summary: row.summary,
    body: row.body,
    tags: parseJsonArray(row.tags),
    tier: row.tier,
    pinned: row.pinned === 1,
    promoted: row.promoted === 1,
    source: row.source,
    sourceKind: row.source_kind ?? inferSourceKind(row.source, undefined, row.run_id, row.type),
    sourcePaths: parseJsonArray(row.source_paths),
    gitHead: row.git_head,
    gitBaseDirtyPaths: parseJsonArray(row.git_base_dirty_paths),
    trustStatus: defaultTrustStatus(row.trust_status ?? undefined),
    staleReason: row.stale_reason,
    lastValidatedAt: row.last_validated_at ?? row.updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapRun(row: RunRow): DocuRun {
  return {
    id: row.id,
    repoId: row.repo_id,
    title: row.title,
    task: row.task,
    status: row.status,
    summary: row.summary,
    body: row.body,
    notableDetails: parseJsonArray(row.notable_details),
    tags: parseJsonArray(row.tags),
    source: row.source,
    gitHead: row.git_head,
    gitBaseDirtyPaths: parseJsonArray(row.git_base_dirty_paths),
    gitChangedPaths: parseJsonArray(row.git_changed_paths),
    startedAt: row.started_at,
    endedAt: row.ended_at
  };
}

function renderRunBody(body: string | undefined, notableDetails: string[]): string | undefined {
  const sections: string[] = [];

  if (body?.trim()) {
    sections.push(body.trim());
  }

  if (notableDetails.length > 0) {
    sections.push(`Notable details:\n${notableDetails.map((detail) => `- ${detail}`).join("\n")}`);
  }

  return sections.length > 0 ? sections.join("\n\n") : undefined;
}

function isLockError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("database is locked");
}

function retryOnLock<T>(operation: () => T, attempts = 3): T {
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return operation();
    } catch (error) {
      lastError = error;

      if (!isLockError(error) || attempt === attempts - 1) {
        throw error;
      }
    }
  }

  throw lastError;
}

function defaultTierForSuggestion(suggestion: InitSuggestion): EntryTier {
  return suggestion.tier ?? (suggestion.type === "project_fact" ? "hot" : "warm");
}

function defaultPinnedForSuggestion(suggestion: InitSuggestion): boolean {
  return suggestion.pinned ?? (suggestion.type === "project_fact");
}

function defaultSourceForInit(mode: InitMode): string {
  return mode === "assisted" ? "init_assisted" : "init";
}

function tagsForInitSuggestion(suggestion: InitSuggestion, mode: InitMode): string[] {
  return cleanTags([...(suggestion.tags ?? []), mode === "assisted" ? "assisted" : "heuristic"]);
}

function agentDirectives(skillName = "docu"): string[] {
  return [
    `Use the \`${skillName}\` skill for knowledge management.`,
    "Use docu for continuity before substantial planning or editing.",
    "After a major feature, task, or milestone, update docu with only the durable decisions, handoffs, and notable results the next agent will need."
  ];
}

function renderAgentOutput(pack: DocuPack, agentName?: string): string {
  return renderPackMarkdown(pack, {
    agentName: agentName ?? "Agent",
    directive: agentDirectives()
  });
}

function buildSections(rankedEntries: RankedEntry[], maxItems: number): DocuPack["sections"] {
  const pinnedFacts = pickTop(
    rankedEntries,
    Math.min(4, maxItems),
    (entry) => entry.pinned && (entry.type === "project_fact" || entry.type === "pin")
  );
  const selectedIds = new Set(pinnedFacts.map((entry) => entry.id));
  const remainingAfterFacts = Math.max(0, maxItems - pinnedFacts.length);

  const handoffs = pickTop(
    rankedEntries,
    Math.min(2, remainingAfterFacts),
    (entry) => entry.type === "handoff",
    selectedIds
  );
  handoffs.forEach((entry) => selectedIds.add(entry.id));
  const remainingAfterHandoffs = Math.max(0, remainingAfterFacts - handoffs.length);

  const decisions = pickTop(
    rankedEntries,
    Math.min(3, remainingAfterHandoffs),
    (entry) => entry.type === "decision" && entry.promoted,
    selectedIds
  );
  decisions.forEach((entry) => selectedIds.add(entry.id));
  const remainingAfterDecisions = Math.max(0, remainingAfterHandoffs - decisions.length);

  const runs = pickTop(
    rankedEntries,
    Math.min(3, remainingAfterDecisions),
    (entry) => entry.type === "run_summary",
    selectedIds
  );
  runs.forEach((entry) => selectedIds.add(entry.id));
  const remainingAfterRuns = Math.max(0, remainingAfterDecisions - runs.length);

  const supporting = pickTop(
    rankedEntries,
    remainingAfterRuns,
    () => true,
    selectedIds
  );

  return [
    { title: "Project Facts", kind: "entries" as const, items: pinnedFacts },
    { title: "Operational Handoffs", kind: "entries" as const, items: handoffs },
    { title: "Active Decisions", kind: "entries" as const, items: decisions },
    { title: "Recent Runs", kind: "entries" as const, items: runs },
    { title: "Supporting Context", kind: "entries" as const, items: supporting }
  ].filter((section) => section.items.length > 0);
}

export class DocuWorkspace {
  readonly repoRoot: string;
  readonly databasePath: string;
  readonly db: DatabaseSync;
  readonly repo: DocuRepo;

  private constructor(repoRoot: string, databasePath: string, db: DatabaseSync, repo: DocuRepo) {
    this.repoRoot = repoRoot;
    this.databasePath = databasePath;
    this.db = db;
    this.repo = repo;
  }

  static open(startDir = process.cwd()): DocuWorkspace {
    const repoRoot = findRepoRoot(startDir);
    ensureDocuDirectory(repoRoot);

    const databasePath = getDatabasePath(repoRoot);
    const db = new DatabaseSync(databasePath);
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("PRAGMA synchronous = NORMAL;");
    db.exec("PRAGMA busy_timeout = 5000;");

    retryOnLock(() => bootstrapDatabase(db));
    const repo = retryOnLock(() => ensureRepoRecord(db, repoRoot));
    return new DocuWorkspace(repoRoot, databasePath, db, repo);
  }

  close(): void {
    this.db.close();
  }

  private getGitSnapshot() {
    return captureGitSnapshot(this.repoRoot);
  }

  private buildEntryTrustContext(entries: DocuEntry[]): EntryTrustEvaluationContext | null {
    const gitSnapshot = this.getGitSnapshot();

    if (!gitSnapshot) {
      return null;
    }

    const committedPathsByHead = new Map<string, string[]>();

    for (const entry of entries) {
      if (!entry.gitHead || committedPathsByHead.has(entry.gitHead)) {
        continue;
      }

      committedPathsByHead.set(entry.gitHead, listCommittedPathsSince(this.repoRoot, entry.gitHead, gitSnapshot.head));
    }

    return {
      currentHead: gitSnapshot.head,
      currentDirtyPaths: gitSnapshot.dirtyPaths,
      committedPathsByHead
    };
  }

  private applyEntryTrust(entries: DocuEntry[]): DocuEntry[] {
    const trustContext = this.buildEntryTrustContext(entries);

    if (!trustContext) {
      return entries;
    }

    return entries.map((entry) =>
      evaluateEntryTrust(
        entry,
        trustContext.currentDirtyPaths,
        entry.gitHead ? trustContext.committedPathsByHead.get(entry.gitHead) ?? [] : []
      )
    );
  }

  private resolveRunChangedPaths(run: DocuRun, gitSnapshot = this.getGitSnapshot()): string[] {
    if (run.gitChangedPaths.length > 0) {
      return run.gitChangedPaths;
    }

    if (!gitSnapshot) {
      return [];
    }

    const committedPaths = run.gitHead ? listCommittedPathsSince(this.repoRoot, run.gitHead, gitSnapshot.head) : [];
    return uniqueStrings([...committedPaths, ...subtractPaths(gitSnapshot.dirtyPaths, run.gitBaseDirtyPaths)]).sort(
      (left, right) => left.localeCompare(right)
    );
  }

  init(options?: { apply?: boolean; mode?: InitMode }): InitResult {
    const mode = options?.mode ?? "heuristic";
    const suggestions = suggestInitialEntries(this.repoRoot, mode);
    const applied = options?.apply ? suggestions.map((suggestion) => this.applyInitSuggestion(suggestion, mode)) : [];
    return { repo: this.repo, mode, suggestions, applied };
  }

  private applyInitSuggestion(suggestion: InitSuggestion, mode: InitMode): DocuEntry {
    const existing = retryOnLock(
      () =>
        this.db
          .prepare(
            `SELECT * FROM entries
             WHERE repo_id = ? AND type = ? AND title = ? AND source LIKE 'init%'
             LIMIT 1`
          )
          .get(this.repo.id, suggestion.type, suggestion.title) as EntryRow | undefined
    );
    const tags = tagsForInitSuggestion(suggestion, mode);
    const tier = defaultTierForSuggestion(suggestion);
    const pinned = defaultPinnedForSuggestion(suggestion);
    const promoted = suggestion.promoted ?? false;
    const source = defaultSourceForInit(mode);
    const gitSnapshot = this.getGitSnapshot();
    const sourcePaths = normalizeSourcePaths(this.repoRoot, suggestion.sourcePaths);
    const sourceKind = inferSourceKind(source, suggestion.sourceKind, null, suggestion.type);
    const gitHead = gitSnapshot?.head ?? null;
    const gitBaseDirtyPaths = normalizeSourcePaths(this.repoRoot, gitSnapshot?.dirtyPaths ?? []);
    const validatedAt = nowIso();

    if (existing) {
      retryOnLock(() =>
        this.db
          .prepare(
            `UPDATE entries
             SET summary = ?, body = ?, tags = ?, tier = ?, pinned = ?, promoted = ?, source = ?,
                 source_kind = ?, source_paths = ?, git_head = ?, git_base_dirty_paths = ?, trust_status = ?,
                 stale_reason = NULL, last_validated_at = ?, updated_at = ?
             WHERE id = ? AND repo_id = ?`
          )
          .run(
            suggestion.summary.trim(),
            suggestion.body?.trim() ?? null,
            toJson(tags),
            tier,
            pinned ? 1 : 0,
            promoted ? 1 : 0,
            source,
            sourceKind,
            toJson(sourcePaths),
            gitHead,
            toJson(gitBaseDirtyPaths),
            FRESH_ENTRY_TRUST_STATUS,
            validatedAt,
            validatedAt,
            existing.id,
            this.repo.id
          )
      );
      return this.getEntry(existing.id);
    }

    return this.addEntry({
      type: suggestion.type,
      title: suggestion.title,
      summary: suggestion.summary,
      body: suggestion.body,
      tags,
      tier,
      pinned,
      promoted,
      source,
      sourceKind: suggestion.sourceKind,
      sourcePaths: suggestion.sourcePaths
    });
  }

  addEntry(input: CreateEntryInput): DocuEntry {
    if (!ALL_ENTRY_TYPES.has(input.type)) {
      throw new Error(`Unsupported entry type: ${input.type}`);
    }

    const tier = input.tier ?? "warm";

    if (!ALL_TIERS.has(tier)) {
      throw new Error(`Unsupported tier: ${tier}`);
    }

    if (!input.title.trim()) {
      throw new Error("Entry title is required.");
    }

    if (!input.summary.trim()) {
      throw new Error("Entry summary is required.");
    }

    const timestamp = nowIso();
    const id = `entry_${randomUUID()}`;
    const tags = cleanTags(input.tags);
    const gitSnapshot = this.getGitSnapshot();
    const activeRun = input.runId ? this.getRun(input.runId) : this.getLatestActiveRun();
    const runId = input.runId ?? activeRun?.id ?? null;
    const sourcePaths = normalizeSourcePaths(
      this.repoRoot,
      input.sourcePaths ?? (activeRun ? this.resolveRunChangedPaths(activeRun, gitSnapshot) : [])
    );
    const source = input.source ?? "manual";
    const sourceKind = inferSourceKind(source, input.sourceKind, runId, input.type);
    const gitHead = input.gitHead ?? gitSnapshot?.head ?? activeRun?.gitHead ?? null;
    const gitBaseDirtyPaths = normalizeSourcePaths(
      this.repoRoot,
      input.gitBaseDirtyPaths ?? gitSnapshot?.dirtyPaths ?? activeRun?.gitBaseDirtyPaths ?? []
    );
    const trustStatus = defaultTrustStatus(input.trustStatus);
    const staleReason = input.staleReason ?? null;
    const lastValidatedAt = input.lastValidatedAt ?? timestamp;

    retryOnLock(() =>
      this.db
        .prepare(
          `INSERT INTO entries (
            id, repo_id, run_id, task_id, type, title, summary, body, tags, tier,
            pinned, promoted, source, source_kind, source_paths, git_head, git_base_dirty_paths,
            trust_status, stale_reason, last_validated_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          this.repo.id,
          runId,
          input.taskId ?? null,
          input.type,
          input.title.trim(),
          input.summary.trim(),
          input.body?.trim() ?? null,
          toJson(tags),
          tier,
          input.pinned ? 1 : 0,
          input.promoted ? 1 : 0,
          source,
          sourceKind,
          toJson(sourcePaths),
          gitHead,
          toJson(gitBaseDirtyPaths),
          trustStatus,
          staleReason,
          lastValidatedAt,
          timestamp,
          timestamp
        )
    );

    return this.getEntry(id);
  }

  getEntry(id: string): DocuEntry {
    const row = retryOnLock(
      () => this.db.prepare("SELECT * FROM entries WHERE id = ? AND repo_id = ?").get(id, this.repo.id) as
        | EntryRow
        | undefined
    );

    if (!row) {
      throw new Error(`Entry not found: ${id}`);
    }

    return this.applyEntryTrust([mapEntry(row)])[0] ?? mapEntry(row);
  }

  listEntries(options?: {
    includeCold?: boolean;
    type?: EntryType;
    pinnedOnly?: boolean;
    promotedOnly?: boolean;
    limit?: number;
  }): DocuEntry[] {
    const rows = retryOnLock(
      () =>
        this.db.prepare("SELECT * FROM entries WHERE repo_id = ? ORDER BY updated_at DESC").all(this.repo.id) as
          | EntryRow[]
          | undefined
    );
    let entries = this.applyEntryTrust((rows ?? []).map(mapEntry));

    if (!options?.includeCold) {
      entries = entries.filter((entry) => entry.tier !== "cold");
    }

    if (options?.type) {
      entries = entries.filter((entry) => entry.type === options.type);
    }

    if (options?.pinnedOnly) {
      entries = entries.filter((entry) => entry.pinned);
    }

    if (options?.promotedOnly) {
      entries = entries.filter((entry) => entry.promoted);
    }

    if (options?.limit) {
      entries = entries.slice(0, options.limit);
    }

    return entries;
  }

  listPinnedEntries(limit = 10): DocuEntry[] {
    return this.listEntries({ pinnedOnly: true, includeCold: true, limit });
  }

  listPromotedDecisions(limit = 10): DocuEntry[] {
    return this.listEntries({ promotedOnly: true, includeCold: false, limit }).filter(
      (entry) => entry.type === "decision"
    );
  }

  setPinned(id: string, pinned: boolean): DocuEntry {
    retryOnLock(() =>
      this.db
        .prepare("UPDATE entries SET pinned = ?, updated_at = ? WHERE id = ? AND repo_id = ?")
        .run(pinned ? 1 : 0, nowIso(), id, this.repo.id)
    );
    return this.getEntry(id);
  }

  promoteEntry(id: string): DocuEntry {
    retryOnLock(() =>
      this.db
        .prepare("UPDATE entries SET promoted = 1, tier = 'hot', updated_at = ? WHERE id = ? AND repo_id = ?")
        .run(nowIso(), id, this.repo.id)
    );
    return this.getEntry(id);
  }

  archiveEntry(id: string): DocuEntry {
    retryOnLock(() =>
      this.db
        .prepare(
          "UPDATE entries SET tier = 'cold', pinned = 0, promoted = 0, updated_at = ? WHERE id = ? AND repo_id = ?"
        )
        .run(nowIso(), id, this.repo.id)
    );
    return this.getEntry(id);
  }

  startRun(input: StartRunInput): DocuRun {
    if (!input.title.trim()) {
      throw new Error("Run title is required.");
    }

    const timestamp = nowIso();
    const id = `run_${randomUUID()}`;
    const tags = cleanTags(input.tags);
    const gitSnapshot = this.getGitSnapshot();

    retryOnLock(() =>
      this.db
        .prepare(
          `INSERT INTO runs (
            id, repo_id, title, task, status, summary, body, notable_details,
            tags, source, git_head, git_base_dirty_paths, git_changed_paths, started_at, ended_at
          ) VALUES (?, ?, ?, ?, 'active', NULL, NULL, '[]', ?, ?, ?, ?, '[]', ?, NULL)`
        )
        .run(
          id,
          this.repo.id,
          input.title.trim(),
          input.task?.trim() ?? null,
          toJson(tags),
          input.source ?? "wrapper",
          gitSnapshot?.head ?? null,
          toJson(gitSnapshot?.dirtyPaths ?? []),
          timestamp
        )
    );

    return this.getRun(id);
  }

  getRun(id: string): DocuRun {
    const row = retryOnLock(
      () => this.db.prepare("SELECT * FROM runs WHERE id = ? AND repo_id = ?").get(id, this.repo.id) as
        | RunRow
        | undefined
    );

    if (!row) {
      throw new Error(`Run not found: ${id}`);
    }

    return mapRun(row);
  }

  listRuns(options?: { status?: "active" | "completed"; limit?: number }): DocuRun[] {
    const rows = retryOnLock(
      () =>
        this.db.prepare("SELECT * FROM runs WHERE repo_id = ? ORDER BY started_at DESC").all(this.repo.id) as
          | RunRow[]
          | undefined
    );
    let runs = (rows ?? []).map(mapRun);

    if (options?.status) {
      runs = runs.filter((run) => run.status === options.status);
    }

    if (options?.limit) {
      runs = runs.slice(0, options.limit);
    }

    return runs;
  }

  getLatestActiveRun(): DocuRun | null {
    const run = this.listRuns({ status: "active", limit: 1 })[0];
    return run ?? null;
  }

  endRun(input: EndRunInput): { run: DocuRun; summaryEntry: DocuEntry } {
    const run = input.runId ? this.getRun(input.runId) : this.getLatestActiveRun();

    if (!run) {
      throw new Error("No active run found. Pass --run with a run id or start a run first.");
    }

    if (run.status !== "active") {
      throw new Error(`Run ${run.id} is already completed.`);
    }

    const notableDetails = cleanTags(input.notableDetails);
    const tags = cleanTags([...run.tags, ...(input.tags ?? [])]);
    const endedAt = nowIso();
    const gitSnapshot = this.getGitSnapshot();
    const changedPaths = normalizeSourcePaths(
      this.repoRoot,
      input.sourcePaths ?? this.resolveRunChangedPaths(run, gitSnapshot)
    );

    retryOnLock(() =>
      this.db
        .prepare(
          `UPDATE runs
           SET status = 'completed',
               summary = ?,
               body = ?,
               notable_details = ?,
               tags = ?,
               source = ?,
               git_head = ?,
               git_base_dirty_paths = ?,
               git_changed_paths = ?,
               ended_at = ?
           WHERE id = ? AND repo_id = ?`
        )
        .run(
          input.summary.trim(),
          input.body?.trim() ?? null,
          toJson(notableDetails),
          toJson(tags),
          input.source ?? "wrapper",
          gitSnapshot?.head ?? run.gitHead ?? null,
          toJson(gitSnapshot?.dirtyPaths ?? run.gitBaseDirtyPaths),
          toJson(changedPaths),
          endedAt,
          run.id,
          this.repo.id
        )
    );

    const completedRun = this.getRun(run.id);
    const summaryEntry = this.addEntry({
      runId: run.id,
      type: "run_summary",
      title: run.title,
      summary: input.summary.trim(),
      body: renderRunBody(input.body, notableDetails),
      tags,
      tier: "hot",
      pinned: false,
      promoted: false,
      source: input.source ?? "wrapper",
      sourceKind: "run",
      sourcePaths: changedPaths,
      gitHead: gitSnapshot?.head ?? run.gitHead ?? null,
      gitBaseDirtyPaths: gitSnapshot?.dirtyPaths ?? run.gitBaseDirtyPaths
    });

    return { run: completedRun, summaryEntry };
  }

  generateStack(options?: GenerateStackOptions): DocuStack {
    const limit = Math.max(1, options?.limit ?? 8);
    const includeCold = options?.includeCold ?? false;
    const activeRun = this.getLatestActiveRun();
    const rankingContext = buildRankingContext(options?.task, activeRun);
    const entries = this.listEntries({ includeCold }).filter(isDefaultRetrievalCandidate);
    const rankedEntries = sortByScore(entries, rankingContext);
    const items: DocuStackItem[] = selectStackEntries(rankedEntries, limit).map((rankedEntry) => ({
      entry: rankedEntry.entry,
      reasons: rankedEntry.reasons
    }));

    const stack: DocuStack = {
      generatedAt: nowIso(),
      task: rankingContext.task,
      limit,
      items,
      text: ""
    };

    stack.text = renderStackMarkdown(stack);
    return stack;
  }

  generatePack(options?: GeneratePackOptions): DocuPack {
    const maxItems = Math.max(1, options?.maxItems ?? 8);
    const includeCold = options?.includeCold ?? false;
    const activeRun = this.getLatestActiveRun();
    const rankingContext = buildRankingContext(options?.task, activeRun);
    const entries = this.listEntries({ includeCold }).filter(isDefaultRetrievalCandidate);
    const sections = buildSections(sortByScore(entries, rankingContext), maxItems);

    const pack: DocuPack = {
      generatedAt: nowIso(),
      task: rankingContext.task,
      maxItems,
      sections,
      text: ""
    };

    pack.text = renderPackMarkdown(pack);
    return pack;
  }

  exportContext(options: ExportOptions): string {
    const pack = this.generatePack(options);
    const output =
      options.format === "json"
        ? JSON.stringify(pack, null, 2)
        : options.format === "agent"
          ? renderAgentOutput(pack, options.agentName)
          : renderPackMarkdown(pack);

    if (options.outputPath) {
      mkdirSync(dirname(options.outputPath), { recursive: true });
      writeFileSync(options.outputPath, output, "utf8");
    }

    return output;
  }
}

function bootstrapDatabase(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS repos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      root_path TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      task TEXT,
      status TEXT NOT NULL,
      summary TEXT,
      body TEXT,
      notable_details TEXT NOT NULL DEFAULT '[]',
      tags TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL,
      git_head TEXT,
      git_base_dirty_paths TEXT NOT NULL DEFAULT '[]',
      git_changed_paths TEXT NOT NULL DEFAULT '[]',
      started_at TEXT NOT NULL,
      ended_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_runs_repo_started
      ON runs(repo_id, started_at DESC);

    CREATE TABLE IF NOT EXISTS entries (
      id TEXT PRIMARY KEY,
      repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
      run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
      task_id TEXT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      body TEXT,
      tags TEXT NOT NULL DEFAULT '[]',
      tier TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      promoted INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL,
      source_kind TEXT,
      source_paths TEXT NOT NULL DEFAULT '[]',
      git_head TEXT,
      git_base_dirty_paths TEXT NOT NULL DEFAULT '[]',
      trust_status TEXT NOT NULL DEFAULT 'fresh',
      stale_reason TEXT,
      last_validated_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_entries_repo_updated
      ON entries(repo_id, updated_at DESC);

    CREATE INDEX IF NOT EXISTS idx_entries_repo_flags
      ON entries(repo_id, pinned, promoted, tier, updated_at DESC);
  `);

  ensureColumn(db, "runs", "git_head", "TEXT");
  ensureColumn(db, "runs", "git_base_dirty_paths", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "runs", "git_changed_paths", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "entries", "source_kind", "TEXT");
  ensureColumn(db, "entries", "source_paths", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "entries", "git_head", "TEXT");
  ensureColumn(db, "entries", "git_base_dirty_paths", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "entries", "trust_status", "TEXT NOT NULL DEFAULT 'fresh'");
  ensureColumn(db, "entries", "stale_reason", "TEXT");
  ensureColumn(db, "entries", "last_validated_at", "TEXT");
}

function ensureColumn(db: DatabaseSync, tableName: string, columnName: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;

  if (columns.some((column) => column.name === columnName)) {
    return;
  }

  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
}

function ensureRepoRecord(db: DatabaseSync, repoRoot: string): DocuRepo {
  const existing = db.prepare("SELECT * FROM repos WHERE root_path = ? LIMIT 1").get(repoRoot) as
    | {
        id: number;
        root_path: string;
        name: string;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (existing) {
    return {
      id: existing.id,
      rootPath: existing.root_path,
      name: existing.name,
      createdAt: existing.created_at,
      updatedAt: existing.updated_at
    };
  }

  const timestamp = nowIso();
  const name = detectRepoName(repoRoot);

  db.prepare("INSERT INTO repos (root_path, name, created_at, updated_at) VALUES (?, ?, ?, ?)")
    .run(repoRoot, name, timestamp, timestamp);

  return ensureRepoRecord(db, repoRoot);
}

export function openWorkspace(startDir = process.cwd()): DocuWorkspace {
  return DocuWorkspace.open(startDir);
}
