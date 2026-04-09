export type EntryType =
  | "project_fact"
  | "run_summary"
  | "decision"
  | "task_note"
  | "handoff"
  | "pin";

export type EntryTier = "hot" | "warm" | "cold";
export type InitMode = "heuristic" | "assisted";
export type EntrySourceKind = "manual" | "init" | "run" | "derived";
export type EntryTrustStatus = "fresh" | "stale_partial" | "stale_full";
export type EntryStaleReason = "git_changed_source_path" | "superseded_by_newer_entry" | (string & {});

export type EntrySource =
  | "manual"
  | "human"
  | "ai"
  | "init"
  | "wrapper"
  | "import"
  | (string & {});

export interface DocuRepo {
  id: number;
  rootPath: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocuRun {
  id: string;
  repoId: number;
  title: string;
  task: string | null;
  status: "active" | "completed";
  summary: string | null;
  body: string | null;
  notableDetails: string[];
  tags: string[];
  source: EntrySource;
  gitHead: string | null;
  gitBaseDirtyPaths: string[];
  gitChangedPaths: string[];
  startedAt: string;
  endedAt: string | null;
}

export interface DocuEntry {
  id: string;
  repoId: number;
  runId: string | null;
  taskId: string | null;
  type: EntryType;
  title: string;
  summary: string;
  body: string | null;
  tags: string[];
  tier: EntryTier;
  pinned: boolean;
  promoted: boolean;
  source: EntrySource;
  sourceKind: EntrySourceKind;
  sourcePaths: string[];
  gitHead: string | null;
  gitBaseDirtyPaths: string[];
  trustStatus: EntryTrustStatus;
  staleReason: EntryStaleReason | null;
  lastValidatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateEntryInput {
  runId?: string | null;
  taskId?: string | null;
  type: EntryType;
  title: string;
  summary: string;
  body?: string;
  tags?: string[];
  tier?: EntryTier;
  pinned?: boolean;
  promoted?: boolean;
  source?: EntrySource;
  sourceKind?: EntrySourceKind;
  sourcePaths?: string[];
  gitHead?: string | null;
  gitBaseDirtyPaths?: string[];
  trustStatus?: EntryTrustStatus;
  staleReason?: EntryStaleReason | null;
  lastValidatedAt?: string | null;
}

export interface StartRunInput {
  title: string;
  task?: string;
  tags?: string[];
  source?: EntrySource;
}

export interface EndRunInput {
  runId?: string;
  summary: string;
  body?: string;
  notableDetails?: string[];
  tags?: string[];
  source?: EntrySource;
  sourcePaths?: string[];
}

export interface InitSuggestion {
  title: string;
  summary: string;
  body?: string;
  tags: string[];
  type: "project_fact" | "handoff";
  tier?: EntryTier;
  pinned?: boolean;
  promoted?: boolean;
  sourceKind?: EntrySourceKind;
  sourcePaths?: string[];
}

export interface InitResult {
  repo: DocuRepo;
  mode: InitMode;
  suggestions: InitSuggestion[];
  applied: DocuEntry[];
}

export interface GeneratePackOptions {
  task?: string;
  maxItems?: number;
  includeCold?: boolean;
}

export interface GenerateStackOptions {
  task?: string;
  limit?: number;
  includeCold?: boolean;
}

export interface DocuPackSection {
  title: string;
  kind: "entries" | "runs";
  items: Array<DocuEntry | DocuRun>;
}

export interface DocuPack {
  generatedAt: string;
  task: string | null;
  maxItems: number;
  sections: DocuPackSection[];
  text: string;
}

export type DocuStackItemReason =
  | "pinned"
  | "promoted"
  | "active-run"
  | "task-match"
  | "recent-handoff"
  | "recent-run"
  | "supporting";

export interface DocuStackItem {
  entry: DocuEntry;
  reasons: DocuStackItemReason[];
}

export interface DocuStack {
  generatedAt: string;
  task: string | null;
  limit: number;
  items: DocuStackItem[];
  text: string;
}

export interface ExportOptions extends GeneratePackOptions {
  format: "markdown" | "json" | "agent";
  outputPath?: string;
  agentName?: string;
}

export interface BenchmarkReadSpec {
  path: string;
  label?: string;
}

export interface BenchmarkDocuWorkflowSpec {
  task?: string;
  maxItems?: number;
  includeCold?: boolean;
  reads?: BenchmarkReadSpec[];
}

export interface BenchmarkBaselineWorkflowSpec {
  reads: BenchmarkReadSpec[];
}

export interface BenchmarkFactCheck {
  id: string;
  description: string;
  pattern: string;
  mode?: "substring" | "regex";
  expectedIn?: "both" | "docu" | "baseline";
}

export interface BenchmarkScenario {
  name: string;
  task: string;
  docu: BenchmarkDocuWorkflowSpec;
  baseline: BenchmarkBaselineWorkflowSpec;
  factChecks?: BenchmarkFactCheck[];
}

export interface BenchmarkSourceBreakdown {
  kind: "docu_pack" | "file";
  label: string;
  path?: string;
  chars: number;
  lines: number;
  estimatedTokens: number;
}

export interface TokenEstimate {
  estimator: string;
  chars: number;
  lines: number;
  estimatedTokens: number;
}

export interface TokenEstimator {
  name: string;
  estimate(text: string): TokenEstimate;
}

export interface AssembledBenchmarkInput extends TokenEstimate {
  workflow: "docu" | "baseline";
  text: string;
  sources: BenchmarkSourceBreakdown[];
}

export interface BenchmarkFactCheckResult {
  id: string;
  description: string;
  expectedIn: "both" | "docu" | "baseline";
  mode: "substring" | "regex";
  pattern: string;
  docuPassed: boolean;
  baselinePassed: boolean;
}

export interface BenchmarkResult {
  scenario: BenchmarkScenario;
  docu: AssembledBenchmarkInput;
  baseline: AssembledBenchmarkInput;
  absoluteSavings: number;
  percentSavings: number;
  factChecks: BenchmarkFactCheckResult[];
  docuFactChecksPassed: boolean;
  baselineFactChecksPassed: boolean;
  resultValid: boolean;
}

export interface BenchmarkSuiteResult {
  estimator: string;
  results: BenchmarkResult[];
  docuTokens: number;
  baselineTokens: number;
  absoluteSavings: number;
  percentSavings: number;
  allResultsValid: boolean;
}
