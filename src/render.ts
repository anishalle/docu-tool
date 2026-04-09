import type {
  DocuEntry,
  DocuPack,
  DocuPackSection,
  DocuRun,
  DocuStack,
  DocuStackItem,
  DocuStackItemReason
} from "./types.js";

const STACK_REASON_ORDER: DocuStackItemReason[] = [
  "pinned",
  "active-run",
  "task-match",
  "promoted",
  "recent-handoff",
  "recent-run",
  "supporting"
];

function renderTrustStatus(entry: DocuEntry): string {
  if (entry.trustStatus === "fresh") {
    return "";
  }

  return entry.trustStatus.replace("_", "-");
}

function renderTags(tags: string[]): string {
  if (tags.length === 0) {
    return "";
  }

  return ` [${tags.join(", ")}]`;
}

function renderEntryFlags(entry: DocuEntry): string {
  const flags: string[] = [];

  if (entry.pinned) {
    flags.push("pinned");
  }

  if (entry.promoted) {
    flags.push("promoted");
  }

  const trustStatus = renderTrustStatus(entry);

  if (trustStatus) {
    flags.push(trustStatus);
  }

  flags.push(entry.tier);
  return flags.join(", ");
}

function orderReasons(reasons: DocuStackItemReason[]): DocuStackItemReason[] {
  return [...reasons].sort(
    (left, right) => STACK_REASON_ORDER.indexOf(left) - STACK_REASON_ORDER.indexOf(right)
  );
}

export function renderEntry(entry: DocuEntry): string {
  const flagText = renderEntryFlags(entry);
  const body = entry.body ? `\n  ${entry.body.replace(/\n/g, "\n  ")}` : "";
  return `- ${entry.title}: ${entry.summary}${renderTags(entry.tags)} (${flagText})${body}`;
}

export function renderRun(run: DocuRun): string {
  const detailText =
    run.notableDetails.length > 0 ? `\n  Details: ${run.notableDetails.join(" | ")}` : "";
  const taskText = run.task ? ` [task: ${run.task}]` : "";
  const summary = run.summary ?? "No summary yet.";
  return `- ${run.title}: ${summary}${taskText}${renderTags(run.tags)}${detailText}`;
}

export function renderStackItem(item: DocuStackItem, index: number): string {
  const reasons = orderReasons(item.reasons).join(", ");
  return `${index + 1}. ${item.entry.title}: ${item.entry.summary}${renderTags(item.entry.tags)} (${renderEntryFlags(item.entry)}; why: ${reasons})`;
}

export function renderEntryListItem(entry: DocuEntry): string {
  const trustStatus = renderTrustStatus(entry);
  const trustSuffix = trustStatus ? ` (${trustStatus})` : "";
  return `- ${entry.id} | ${entry.type} | ${entry.title}: ${entry.summary}${trustSuffix}`;
}

export function renderRunListItem(run: DocuRun): string {
  return `- ${run.id} | ${run.status} | ${run.title}: ${run.summary ?? "No summary yet."}`;
}

export function renderEntryDetail(entry: DocuEntry): string {
  const lines = [
    `ID: ${entry.id}`,
    `Type: ${entry.type}`,
    `Tier: ${entry.tier}`,
    `Pinned: ${entry.pinned ? "yes" : "no"}`,
    `Promoted: ${entry.promoted ? "yes" : "no"}`,
    `Source: ${entry.source}`,
    `Source kind: ${entry.sourceKind}`,
    `Trust: ${entry.trustStatus}`,
    `Stale reason: ${entry.staleReason ?? "-"}`,
    `Last validated: ${entry.lastValidatedAt ?? "-"}`,
    `Git head: ${entry.gitHead ?? "-"}`,
    `Source paths: ${entry.sourcePaths.length > 0 ? entry.sourcePaths.join(", ") : "-"}`,
    `Created: ${entry.createdAt}`,
    `Updated: ${entry.updatedAt}`,
    `Tags: ${entry.tags.length > 0 ? entry.tags.join(", ") : "-"}`,
    "",
    `Title: ${entry.title}`,
    `Summary: ${entry.summary}`
  ];

  if (entry.body) {
    lines.push("", "Body:", entry.body);
  }

  return lines.join("\n");
}

export function renderRunDetail(run: DocuRun): string {
  const lines = [
    `ID: ${run.id}`,
    `Status: ${run.status}`,
    `Source: ${run.source}`,
    `Git head: ${run.gitHead ?? "-"}`,
    `Baseline dirty paths: ${run.gitBaseDirtyPaths.length > 0 ? run.gitBaseDirtyPaths.join(", ") : "-"}`,
    `Changed paths: ${run.gitChangedPaths.length > 0 ? run.gitChangedPaths.join(", ") : "-"}`,
    `Started: ${run.startedAt}`,
    `Ended: ${run.endedAt ?? "-"}`,
    `Task: ${run.task ?? "-"}`,
    `Tags: ${run.tags.length > 0 ? run.tags.join(", ") : "-"}`,
    "",
    `Title: ${run.title}`,
    `Summary: ${run.summary ?? "No summary yet."}`
  ];

  if (run.body) {
    lines.push("", "Body:", run.body);
  }

  if (run.notableDetails.length > 0) {
    lines.push("", "Notable details:", ...run.notableDetails.map((detail) => `- ${detail}`));
  }

  return lines.join("\n");
}

function renderSection(section: DocuPackSection): string {
  if (section.items.length === 0) {
    return "";
  }

  const lines =
    section.kind === "entries"
      ? (section.items as DocuEntry[]).map(renderEntry)
      : (section.items as DocuRun[]).map(renderRun);

  return [`## ${section.title}`, ...lines].join("\n");
}

export function renderPackMarkdown(
  pack: DocuPack,
  options?: { agentName?: string; directive?: string[] }
): string {
  const header: string[] = [];

  if (options?.directive && options.directive.length > 0) {
    header.push(...options.directive, "");
  }

  header.push(
    options?.agentName ? `# ${options.agentName} Context` : "# Context Pack",
    `Generated: ${pack.generatedAt}`,
    `Task: ${pack.task ?? "general continuity"}`,
    ""
  );

  const sections = pack.sections.map(renderSection).filter(Boolean);
  return [...header, ...sections].join("\n");
}

export function renderStackMarkdown(stack: DocuStack): string {
  const header = [
    "# Working Stack",
    `Generated: ${stack.generatedAt}`,
    `Task: ${stack.task ?? "general continuity"}`,
    ""
  ];
  const lines =
    stack.items.length > 0 ? stack.items.map((item, index) => renderStackItem(item, index)) : ["- No stack items."];
  return [...header, ...lines].join("\n");
}

export function renderWorkspaceOverview(items: {
  pins: DocuEntry[];
  decisions: DocuEntry[];
  runs: DocuRun[];
}): string {
  const lines: string[] = ["# Docu Workspace", ""];

  lines.push("## Pinned facts");
  lines.push(...(items.pins.length > 0 ? items.pins.map(renderEntry) : ["- No pinned facts yet."]));
  lines.push("");
  lines.push("## Promoted decisions");
  lines.push(
    ...(items.decisions.length > 0 ? items.decisions.map(renderEntry) : ["- No promoted decisions yet."])
  );
  lines.push("");
  lines.push("## Recent runs");
  lines.push(...(items.runs.length > 0 ? items.runs.map(renderRun) : ["- No runs captured yet."]));

  return lines.join("\n");
}
