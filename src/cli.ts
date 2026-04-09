import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  DEFAULT_BENCHMARK_ESTIMATOR_NAME,
  loadBenchmarkScenarios,
  renderBenchmarkMarkdown,
  renderBenchmarkTable,
  runBenchmarkSuite,
  serializeBenchmarkSuite
} from "./benchmark.js";
import { browseWorkspace } from "./browser.js";
import { renderEntryDetail, renderEntryListItem, renderRunDetail, renderRunListItem } from "./render.js";
import { openWorkspace } from "./store.js";
import type {
  CreateEntryInput,
  EndRunInput,
  EntryTier,
  EntryType,
  ExportOptions,
  InitMode,
  InitResult,
  StartRunInput
} from "./types.js";

type ParsedArgs = {
  positionals: string[];
  flags: Map<string, string[]>;
};

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string[]>();

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (token === undefined) {
      continue;
    }

    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }

    const [name = "", inlineValue] = token.slice(2).split("=", 2);
    const values = flags.get(name) ?? [];

    if (inlineValue !== undefined) {
      values.push(inlineValue);
      flags.set(name, values);
      continue;
    }

    const next = argv[index + 1];

    if (next && !next.startsWith("--")) {
      values.push(next);
      flags.set(name, values);
      index += 1;
      continue;
    }

    values.push("true");
    flags.set(name, values);
  }

  return { positionals, flags };
}

function compactStrings(values: Array<string | undefined>): string[] {
  return values.filter((value): value is string => Boolean(value));
}

function getFlag(args: ParsedArgs, name: string): string | undefined {
  return args.flags.get(name)?.at(-1);
}

function getFlags(args: ParsedArgs, name: string): string[] {
  return args.flags.get(name) ?? [];
}

function hasFlag(args: ParsedArgs, name: string): boolean {
  return args.flags.has(name);
}

function parseNumberFlag(args: ParsedArgs, name: string, fallback: number): number {
  const raw = getFlag(args, name);

  if (!raw) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);

  if (Number.isNaN(parsed) || parsed <= 0) {
    throw new Error(`--${name} must be a positive integer.`);
  }

  return parsed;
}

function helpText(): string {
  return `
docu: repo-scoped AI context management

Commands:
  docu init [--apply] [--mode heuristic|assisted] [--json]
  docu add --type <type> --title <title> --summary <summary> [--body <body>] [--tag <tag>]... [--source-path <path>]...
  docu run start --title <title> [--task <task>] [--tag <tag>]...
  docu run end [--run <id>] --summary <summary> [--body <body>] [--detail <detail>]... [--source-path <path>]...
  docu stack [--task <task>] [--limit <n>] [--include-cold] [--json]
  docu list entries [--type <type>] [--pinned] [--promoted] [--include-cold] [--limit <n>] [--json]
  docu list runs [--status active|completed] [--limit <n>] [--json]
  docu show <entry-id|run-id> [--json]
  docu browse
  docu pack [--task <task>] [--max-items <n>] [--include-cold] [--json]
  docu benchmark tokens [--scenario <path>] [--task <task>] [--format json|markdown|table] [--output <path>] [--include-text]
  docu pin <entry-id>
  docu unpin <entry-id>
  docu promote <entry-id>
  docu archive <entry-id>
  docu export --format <markdown|json|agent> [--output <path>] [--task <task>] [--agent <name>]
`.trim();
}

function ensureString(value: string | undefined, description: string): string {
  if (!value?.trim()) {
    throw new Error(`${description} is required.`);
  }

  return value.trim();
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function summarizeInit(result: InitResult): string {
  const lines = [
    `Initialized docu for ${result.repo.name}.`,
    `Database: ${result.repo.rootPath}/.docu-tool/docu.sqlite`,
    `Mode: ${result.mode}`,
    ""
  ];

  if (result.applied.length > 0) {
    lines.push("Saved init entries:");
    lines.push(...result.applied.map((entry) => `- ${entry.title}: ${entry.summary}`));
  } else {
    lines.push("Suggested init entries:");
    lines.push(...result.suggestions.map((suggestion) => `- ${suggestion.title}: ${suggestion.summary}`));
    lines.push("");
    lines.push(`Run \`docu init --mode ${result.mode} --apply\` to save these suggestions and create AGENTS.md.`);
  }

  return lines.join("\n");
}

function asEntryType(value: string): EntryType {
  return value as EntryType;
}

function asTier(value: string | undefined): EntryTier | undefined {
  return value as EntryTier | undefined;
}

function asInitMode(value: string | undefined): InitMode {
  return value === "assisted" ? "assisted" : "heuristic";
}

function printLines(title: string, lines: string[]): void {
  process.stdout.write(`${title}\n`);
  process.stdout.write(`${lines.length > 0 ? lines.join("\n") : "- No results."}\n`);
}

function ensureBenchmarkFormat(value: string | undefined): "json" | "markdown" | "table" {
  if (!value || value === "table") {
    return "table";
  }

  if (value === "json" || value === "markdown") {
    return value;
  }

  throw new Error(`Unsupported benchmark format: ${value}`);
}

function ensureBenchmarkEstimator(value: string | undefined): string {
  if (!value || value === DEFAULT_BENCHMARK_ESTIMATOR_NAME) {
    return DEFAULT_BENCHMARK_ESTIMATOR_NAME;
  }

  throw new Error(`Unsupported benchmark estimator: ${value}`);
}

function writeOutputFile(outputPath: string, content: string): void {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, content, "utf8");
}

export async function runCli(argv = process.argv.slice(2)): Promise<number> {
  const [command, subcommand, ...rest] = argv;

  if (!command || command === "--help" || command === "help") {
    process.stdout.write(`${helpText()}\n`);
    return 0;
  }

  if (command === "--version" || command === "version") {
    process.stdout.write("0.1.0\n");
    return 0;
  }

  const workspace = openWorkspace(process.cwd());

  try {
    if (command === "init") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const apply = hasFlag(args, "apply");
      const result = workspace.init({
        apply,
        mode: asInitMode(getFlag(args, "mode"))
      });

      if (apply) {
        workspace.exportContext({
          format: "agent",
          task: "What should a fresh agent know before working in this repo?",
          maxItems: 12,
          outputPath: resolve(workspace.repoRoot, "AGENTS.md")
        });
      }

      if (hasFlag(args, "json")) {
        printJson(result);
      } else {
        const message = summarizeInit(result);
        process.stdout.write(
          `${apply ? `${message}\n\nCreated or refreshed ${resolve(workspace.repoRoot, "AGENTS.md")}.` : message}\n`
        );
      }

      return 0;
    }

    if (command === "add") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const entryInput: CreateEntryInput = {
        type: asEntryType(ensureString(getFlag(args, "type"), "Entry type")),
        title: ensureString(getFlag(args, "title"), "Entry title"),
        summary: ensureString(getFlag(args, "summary"), "Entry summary"),
        body: getFlag(args, "body"),
        tags: getFlags(args, "tag"),
        sourcePaths: getFlags(args, "source-path"),
        tier: asTier(getFlag(args, "tier")),
        pinned: hasFlag(args, "pin"),
        promoted: hasFlag(args, "promoted"),
        source: getFlag(args, "source") ?? "manual",
        runId: getFlag(args, "run"),
        taskId: getFlag(args, "task-id")
      };
      const entry = workspace.addEntry(entryInput);
      process.stdout.write(`Saved ${entry.id} (${entry.type}).\n`);
      return 0;
    }

    if (command === "run" && subcommand === "start") {
      const args = parseArgs(rest);
      const runInput: StartRunInput = {
        title: ensureString(getFlag(args, "title"), "Run title"),
        task: getFlag(args, "task"),
        tags: getFlags(args, "tag"),
        source: getFlag(args, "source") ?? "wrapper"
      };
      const run = workspace.startRun(runInput);
      process.stdout.write(`Started run ${run.id}: ${run.title}\n`);
      return 0;
    }

    if (command === "run" && subcommand === "end") {
      const args = parseArgs(rest);
      const runInput: EndRunInput = {
        runId: getFlag(args, "run"),
        summary: ensureString(getFlag(args, "summary"), "Run summary"),
        body: getFlag(args, "body"),
        notableDetails: getFlags(args, "detail"),
        tags: getFlags(args, "tag"),
        sourcePaths: getFlags(args, "source-path"),
        source: getFlag(args, "source") ?? "wrapper"
      };
      const result = workspace.endRun(runInput);
      process.stdout.write(`Completed ${result.run.id} and saved ${result.summaryEntry.id}.\n`);
      return 0;
    }

    if (command === "list" && subcommand === "entries") {
      const args = parseArgs(rest);
      const typeFlag = getFlag(args, "type");
      const entries = workspace.listEntries({
        includeCold: hasFlag(args, "include-cold"),
        type: typeFlag ? asEntryType(typeFlag) : undefined,
        pinnedOnly: hasFlag(args, "pinned"),
        promotedOnly: hasFlag(args, "promoted"),
        limit: parseNumberFlag(args, "limit", 20)
      });

      if (hasFlag(args, "json")) {
        printJson(entries);
      } else {
        printLines("Entries", entries.map(renderEntryListItem));
      }

      return 0;
    }

    if (command === "list" && subcommand === "runs") {
      const args = parseArgs(rest);
      const status = getFlag(args, "status");
      const runs = workspace.listRuns({
        status: status === "active" || status === "completed" ? status : undefined,
        limit: parseNumberFlag(args, "limit", 20)
      });

      if (hasFlag(args, "json")) {
        printJson(runs);
      } else {
        printLines("Runs", runs.map(renderRunListItem));
      }

      return 0;
    }

    if (command === "show") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const explicitKind = args.positionals[0] === "entry" || args.positionals[0] === "run" ? args.positionals[0] : null;
      const id = ensureString(explicitKind ? args.positionals[1] : args.positionals[0], "Entry or run id");
      const kind = explicitKind ?? (id.startsWith("run_") ? "run" : "entry");

      if (kind === "run") {
        const run = workspace.getRun(id);
        if (hasFlag(args, "json")) {
          printJson(run);
        } else {
          process.stdout.write(`${renderRunDetail(run)}\n`);
        }
      } else {
        const entry = workspace.getEntry(id);
        if (hasFlag(args, "json")) {
          printJson(entry);
        } else {
          process.stdout.write(`${renderEntryDetail(entry)}\n`);
        }
      }

      return 0;
    }

    if (command === "browse") {
      const overview = await browseWorkspace(workspace);
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        process.stdout.write(`${overview}\n`);
      }
      return 0;
    }

    if (command === "stack") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const stack = workspace.generateStack({
        task: getFlag(args, "task"),
        limit: parseNumberFlag(args, "limit", 8),
        includeCold: hasFlag(args, "include-cold")
      });

      if (hasFlag(args, "json")) {
        printJson(stack);
      } else {
        process.stdout.write(`${stack.text}\n`);
      }

      return 0;
    }

    if (command === "pack") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const pack = workspace.generatePack({
        task: getFlag(args, "task"),
        maxItems: parseNumberFlag(args, "max-items", 8),
        includeCold: hasFlag(args, "include-cold")
      });

      if (hasFlag(args, "json")) {
        printJson(pack);
      } else {
        process.stdout.write(`${pack.text}\n`);
      }

      return 0;
    }

    if (command === "benchmark" && subcommand === "tokens") {
      const args = parseArgs(rest);
      const format = ensureBenchmarkFormat(getFlag(args, "format"));
      ensureBenchmarkEstimator(getFlag(args, "estimator"));
      const scenarioPath = resolve(process.cwd(), getFlag(args, "scenario") ?? "benchmarks/scenarios");
      const taskOverride = getFlag(args, "task")?.trim();
      const scenarios = loadBenchmarkScenarios(scenarioPath).map((scenario) =>
        taskOverride
          ? {
              ...scenario,
              task: taskOverride,
              docu: {
                ...scenario.docu,
                task: taskOverride
              }
            }
          : scenario
      );
      const result = runBenchmarkSuite(scenarios, workspace.repoRoot);
      const outputPath = getFlag(args, "output");
      const content =
        format === "json"
          ? JSON.stringify(serializeBenchmarkSuite(result, { includeText: hasFlag(args, "include-text") }), null, 2)
          : format === "markdown"
            ? renderBenchmarkMarkdown(result)
            : renderBenchmarkTable(result);

      if (outputPath) {
        const resolvedPath = resolve(process.cwd(), outputPath);
        writeOutputFile(resolvedPath, content);
        process.stdout.write(`Saved benchmark output to ${resolvedPath}\n`);
      } else {
        process.stdout.write(`${content}\n`);
      }

      return 0;
    }

    if (command === "pin") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const entryId = ensureString(args.positionals[0], "Entry id");
      const entry = workspace.setPinned(entryId, true);
      process.stdout.write(`Pinned ${entry.id}.\n`);
      return 0;
    }

    if (command === "unpin") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const entryId = ensureString(args.positionals[0], "Entry id");
      const entry = workspace.setPinned(entryId, false);
      process.stdout.write(`Unpinned ${entry.id}.\n`);
      return 0;
    }

    if (command === "promote") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const entryId = ensureString(args.positionals[0], "Entry id");
      const entry = workspace.promoteEntry(entryId);
      process.stdout.write(`Promoted ${entry.id}.\n`);
      return 0;
    }

    if (command === "archive") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const entryId = ensureString(args.positionals[0], "Entry id");
      const entry = workspace.archiveEntry(entryId);
      process.stdout.write(`Archived ${entry.id}.\n`);
      return 0;
    }

    if (command === "export") {
      const args = parseArgs(compactStrings([subcommand, ...rest]));
      const format = ensureString(getFlag(args, "format"), "Export format") as ExportOptions["format"];
      const outputPath = getFlag(args, "output");
      const content = workspace.exportContext({
        format,
        outputPath: outputPath ? resolve(process.cwd(), outputPath) : undefined,
        task: getFlag(args, "task"),
        maxItems: parseNumberFlag(args, "max-items", 8),
        includeCold: hasFlag(args, "include-cold"),
        agentName: getFlag(args, "agent")
      });

      if (outputPath) {
        process.stdout.write(`Exported ${format} context to ${resolve(process.cwd(), outputPath)}\n`);
      } else {
        process.stdout.write(`${content}\n`);
      }

      return 0;
    }

    process.stderr.write(`${helpText()}\n`);
    return 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  } finally {
    workspace.close();
  }
}
