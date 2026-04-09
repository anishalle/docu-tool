import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { detectRepoName, readOptionalFile } from "./repo.js";
import type { InitMode, InitSuggestion } from "./types.js";

const IGNORED_TOP_LEVEL_NAMES = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  "out",
  "tmp",
  "temp",
  "vendor",
  "target"
]);

function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_>#-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateSentence(text: string, maxLength = 260): string {
  if (text.length <= maxLength) {
    return text;
  }

  const candidate = text.slice(0, maxLength + 1);
  const punctuationIndex = Math.max(
    candidate.lastIndexOf(". "),
    candidate.lastIndexOf("? "),
    candidate.lastIndexOf("! ")
  );

  if (punctuationIndex >= Math.floor(maxLength * 0.55)) {
    return candidate.slice(0, punctuationIndex + 1).trim();
  }

  const whitespaceIndex = candidate.lastIndexOf(" ");
  return `${candidate.slice(0, whitespaceIndex > 0 ? whitespaceIndex : maxLength).trim()}...`;
}

function firstParagraph(markdown: string): string | null {
  const blocks = markdown
    .split(/\r?\n\r?\n/)
    .map((block) =>
      block
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"))
        .join(" ")
        .trim()
    )
    .filter(Boolean);

  if (blocks.length === 0) {
    return null;
  }

  return truncateSentence(stripMarkdown(blocks[0] ?? ""));
}

function extractReadmeHeadings(markdown: string): string[] {
  return markdown
    .split(/\r?\n/)
    .map((line) => line.match(/^#{1,6}\s+(.+)$/)?.[1]?.trim())
    .filter((heading): heading is string => Boolean(heading))
    .slice(0, 6);
}

function detectRuntime(repoRoot: string): string[] {
  const facts: string[] = [];
  const packageJsonRaw = readOptionalFile(repoRoot, "package.json");

  if (packageJsonRaw) {
    try {
      const packageJson = JSON.parse(packageJsonRaw) as {
        type?: string;
        scripts?: Record<string, string>;
        devDependencies?: Record<string, string>;
        dependencies?: Record<string, string>;
      };

      facts.push("Node.js project");

      if (packageJson.type === "module") {
        facts.push("ES modules");
      }

      const dependencyText = JSON.stringify({
        dependencies: packageJson.dependencies,
        devDependencies: packageJson.devDependencies
      }).toLowerCase();

      if (dependencyText.includes("typescript")) {
        facts.push("TypeScript");
      }

      if (dependencyText.includes("sqlite")) {
        facts.push("SQLite");
      }

      if (packageJson.scripts && Object.keys(packageJson.scripts).length > 0) {
        facts.push(`Scripts: ${Object.keys(packageJson.scripts).join(", ")}`);
      }
    } catch {
      facts.push("Node.js project");
    }
  }

  if (existsSync(join(repoRoot, "tsconfig.json")) && !facts.includes("TypeScript")) {
    facts.push("TypeScript");
  }

  return facts;
}

function detectTopLevelShape(repoRoot: string): string[] {
  const items = readdirSync(repoRoot, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith("."))
    .filter((entry) => !IGNORED_TOP_LEVEL_NAMES.has(entry.name))
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .sort((left, right) => left.localeCompare(right));

  return items.slice(0, 8);
}

function detectPrimaryCommands(repoRoot: string): string[] {
  const packageJsonRaw = readOptionalFile(repoRoot, "package.json");

  if (!packageJsonRaw) {
    return [];
  }

  try {
    const packageJson = JSON.parse(packageJsonRaw) as {
      scripts?: Record<string, string>;
    };

    return Object.keys(packageJson.scripts ?? {}).slice(0, 6);
  } catch {
    return [];
  }
}

function detectAgentArtifacts(repoRoot: string): string[] {
  const artifacts: string[] = [];

  if (existsSync(join(repoRoot, "AGENTS.md"))) {
    artifacts.push("AGENTS.md");
  }

  if (existsSync(join(repoRoot, "CLAUDE.md"))) {
    artifacts.push("CLAUDE.md");
  }

  if (existsSync(join(repoRoot, "skills"))) {
    artifacts.push("skills/");
  }

  return artifacts;
}

function buildHeuristicSuggestions(repoRoot: string): InitSuggestion[] {
  const suggestions: InitSuggestion[] = [];
  const repoName = detectRepoName(repoRoot);
  const readme = readOptionalFile(repoRoot, "README.md");
  const summary = readme ? firstParagraph(readme) : null;

  suggestions.push({
    type: "project_fact",
    title: "Project purpose",
    summary: summary ?? `${repoName} is the current repository being managed by docu.`,
    body: readme ? "Derived from README.md and meant to replace re-reading the repo overview every run." : undefined,
    tags: ["overview", "init"],
    tier: "hot",
    pinned: true,
    sourceKind: "init",
    sourcePaths: readme ? ["README.md"] : undefined
  });

  const runtimeFacts = detectRuntime(repoRoot);

  if (runtimeFacts.length > 0) {
    suggestions.push({
      type: "project_fact",
      title: "Working environment",
      summary: runtimeFacts.join(" | "),
      body: "Captured during init so future sessions can recall the baseline stack quickly.",
      tags: ["stack", "runtime", "init"],
      tier: "hot",
      pinned: true,
      sourceKind: "init",
      sourcePaths: [
        ...(readOptionalFile(repoRoot, "package.json") ? ["package.json"] : []),
        ...(existsSync(join(repoRoot, "tsconfig.json")) ? ["tsconfig.json"] : [])
      ]
    });
  }

  const shape = detectTopLevelShape(repoRoot);

  if (shape.length > 0) {
    suggestions.push({
      type: "project_fact",
      title: "Top-level repo shape",
      summary: shape.join(", "),
      body: "Useful for orienting future runs without re-scanning the repository tree.",
      tags: ["layout", "filesystem", "init"],
      tier: "warm",
      pinned: false
    });
  }

  return suggestions;
}

function buildAssistedSuggestions(repoRoot: string): InitSuggestion[] {
  const suggestions = buildHeuristicSuggestions(repoRoot);
  const readme = readOptionalFile(repoRoot, "README.md");
  const headings = readme ? extractReadmeHeadings(readme).filter((heading) => heading !== detectRepoName(repoRoot)) : [];
  const primaryCommands = detectPrimaryCommands(repoRoot);
  const agentArtifacts = detectAgentArtifacts(repoRoot);

  if (primaryCommands.length > 0) {
    suggestions.push({
      type: "project_fact",
      title: "Primary commands",
      summary: primaryCommands.map((command) => `npm run ${command}`).join(" | "),
      body: "Useful as a compact developer workflow hint before inspecting package.json in detail.",
      tags: ["commands", "workflow", "init", "assisted"],
      tier: "hot",
      pinned: true,
      sourceKind: "init",
      sourcePaths: ["package.json"]
    });
  }

  if (headings.length > 0) {
    suggestions.push({
      type: "project_fact",
      title: "Key repo topics",
      summary: headings.join(" | "),
      body: "Derived from README headings to show the main topics a future agent may want to inspect.",
      tags: ["readme", "topics", "init", "assisted"],
      tier: "warm",
      pinned: false,
      sourceKind: "init",
      sourcePaths: ["README.md"]
    });
  }

  suggestions.push({
    type: "handoff",
    title: "Initial workflow handoff",
    summary: "Use docu for continuity before substantial work: inspect a pack, read the relevant code, then capture durable decisions or handoffs at the end.",
    body:
      agentArtifacts.length > 0
        ? `Agent-facing artifacts already exist: ${agentArtifacts.join(", ")}. Prefer the docu skill and the latest pack before re-reading broad repo context.`
        : "Start with a task-specific pack, then inspect the code paths that matter. Avoid turning init output into a substitute for source inspection.",
    tags: ["workflow", "handoff", "init", "assisted"],
    tier: "hot",
    pinned: false
  });

  return suggestions;
}

export function suggestInitialEntries(repoRoot: string, mode: InitMode = "heuristic"): InitSuggestion[] {
  return mode === "assisted" ? buildAssistedSuggestions(repoRoot) : buildHeuristicSuggestions(repoRoot);
}
