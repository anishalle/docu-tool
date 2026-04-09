import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import {
  loadBenchmarkScenarios,
  openWorkspace,
  runBenchmarkScenario,
  runBenchmarkSuite,
  serializeBenchmarkSuite
} from "../src/index.js";

const tempDirectories: string[] = [];

afterEach(() => {
  while (tempDirectories.length > 0) {
    const directory = tempDirectories.pop();

    if (directory) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

function docuEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PATH: `${process.cwd()}:${process.env.PATH ?? ""}`
  };
}

function runDocu(repoRoot: string, args: string[]) {
  return spawnSync("docu", args, {
    cwd: repoRoot,
    env: docuEnv(),
    encoding: "utf8"
  });
}

function runGit(repoRoot: string, args: string[]) {
  const result = spawnSync("git", ["-C", repoRoot, ...args], {
    encoding: "utf8"
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result;
}

function createBenchmarkRepo(name = "benchmark-repo"): string {
  const directory = mkdtempSync(join(tmpdir(), "docu-benchmark-"));
  tempDirectories.push(directory);
  mkdirSync(join(directory, ".git"));
  mkdirSync(join(directory, "src"), { recursive: true });
  mkdirSync(join(directory, "benchmarks", "scenarios"), { recursive: true });
  writeFileSync(
    join(directory, "README.md"),
    `# ${name}\n\n${name} stores compact context for agent workflows.\n\nPrimary commands: npm run build and npm run test.\n\n## Usage\nRun the CLI to inspect prior runs.\n`,
    "utf8"
  );
  writeFileSync(
    join(directory, "GUIDE.md"),
    [
      "# Working Guide",
      "",
      "Agents should orient quickly, learn the repo purpose, and identify the main commands before reading the core implementation.",
      "",
      "This guide repeats the practical workflow: inspect repo context, identify the primary commands, and only then open the relevant source files.",
      "",
      "Use the build and test commands during validation."
    ].join("\n"),
    "utf8"
  );
  writeFileSync(
    join(directory, "package.json"),
    JSON.stringify(
      {
        name,
        type: "module",
        scripts: {
          build: "tsc -p tsconfig.json",
          test: "node --test"
        }
      },
      null,
      2
    ),
    "utf8"
  );
  writeFileSync(
    join(directory, "src", "core.ts"),
    "export function coreLogic(): string {\n  return \"core logic for benchmark coverage\";\n}\n",
    "utf8"
  );
  return directory;
}

function createGitBenchmarkRepo(name = "git-benchmark-repo"): string {
  const directory = createBenchmarkRepo(name);
  rmSync(join(directory, ".git"), { recursive: true, force: true });
  runGit(directory, ["init"]);
  runGit(directory, ["config", "user.name", "Docu Test"]);
  runGit(directory, ["config", "user.email", "docu@example.com"]);
  runGit(directory, ["add", "README.md", "GUIDE.md", "package.json", "src/core.ts"]);
  runGit(directory, ["commit", "-m", "Initial benchmark state"]);
  return directory;
}

function seedDocu(repoRoot: string): void {
  const workspace = openWorkspace(repoRoot);

  workspace.addEntry({
    type: "project_fact",
    title: "Project purpose",
    summary: "stores compact context for agent workflows",
    tags: ["overview"],
    tier: "hot",
    pinned: true
  });
  workspace.addEntry({
    type: "project_fact",
    title: "Primary commands",
    summary: "npm run build | npm run test",
    tags: ["commands"],
    tier: "hot",
    pinned: true
  });
  workspace.addEntry({
    type: "handoff",
    title: "Initial workflow handoff",
    summary: "Use docu before broad repo exploration.",
    tags: ["workflow"],
    tier: "hot"
  });
  workspace.close();
}

function writeScenario(repoRoot: string, fileName: string, scenario: object): string {
  const scenarioPath = join(repoRoot, "benchmarks", "scenarios", fileName);
  writeFileSync(scenarioPath, JSON.stringify(scenario, null, 2), "utf8");
  return scenarioPath;
}

test("benchmark suite reports prompt savings and preserves required facts", () => {
  const repoRoot = createBenchmarkRepo();
  seedDocu(repoRoot);
  writeScenario(repoRoot, "orientation.json", {
    name: "orientation",
    task: "What should a fresh agent know before working in this repo?",
    docu: {
      maxItems: 6,
      reads: [{ path: "src/core.ts" }]
    },
    baseline: {
      reads: [{ path: "README.md" }, { path: "GUIDE.md" }, { path: "package.json" }, { path: "src/core.ts" }]
    },
    factChecks: [
      {
        id: "purpose",
        description: "Both workflows should include the repo purpose.",
        pattern: "stores compact context for agent workflows",
        expectedIn: "both"
      },
      {
        id: "commands",
        description: "Both workflows should include the build command.",
        pattern: "npm run build",
        expectedIn: "both"
      },
      {
        id: "implementation",
        description: "Both workflows should include the targeted implementation file.",
        pattern: "core logic for benchmark coverage",
        expectedIn: "both"
      }
    ]
  });

  const scenarios = loadBenchmarkScenarios(join(repoRoot, "benchmarks", "scenarios"));
  const suite = runBenchmarkSuite(scenarios, repoRoot);

  assert.equal(suite.results.length, 1);
  assert.equal(suite.allResultsValid, true);
  assert.ok(suite.absoluteSavings > 0);
  assert.ok(suite.results[0]);
  assert.ok(suite.results[0]!.docu.estimatedTokens < suite.results[0]!.baseline.estimatedTokens);

  const serialized = serializeBenchmarkSuite(suite);
  const firstResult = serialized.results[0];
  assert.ok(firstResult);
  assert.equal("text" in firstResult.docu, false);
});

test("benchmark scenario is invalid when docu drops required context", () => {
  const repoRoot = createBenchmarkRepo("invalid-benchmark-repo");
  seedDocu(repoRoot);

  const result = runBenchmarkScenario(
    {
      name: "invalid",
      task: "Check missing context handling",
      docu: {
        maxItems: 4,
        reads: []
      },
      baseline: {
        reads: [{ path: "README.md" }]
      },
      factChecks: [
        {
          id: "implementation",
          description: "Both workflows should include the targeted implementation file.",
          pattern: "core logic for benchmark coverage",
          expectedIn: "both"
        }
      ]
    },
    repoRoot
  );

  assert.equal(result.resultValid, false);
  assert.equal(result.docuFactChecksPassed, false);
});

test("benchmark assembly excludes stale implementation notes from docu context", () => {
  const repoRoot = createGitBenchmarkRepo("stale-benchmark-repo");
  const workspace = openWorkspace(repoRoot);
  workspace.addEntry({
    type: "project_fact",
    title: "Project purpose",
    summary: "stores compact context for agent workflows",
    tags: ["overview"],
    tier: "hot",
    pinned: true,
    sourcePaths: ["README.md"]
  });
  workspace.addEntry({
    type: "task_note",
    title: "Stale implementation note",
    summary: "Old note about core implementation details.",
    tags: ["implementation"],
    tier: "warm",
    sourcePaths: ["src/core.ts"]
  });
  workspace.close();

  writeFileSync(
    join(repoRoot, "src", "core.ts"),
    "export function coreLogic(): string {\n  return \"updated core logic for benchmark coverage\";\n}\n",
    "utf8"
  );

  const result = runBenchmarkScenario(
    {
      name: "stale-implementation",
      task: "Inspect current implementation details without pulling stale summaries.",
      docu: {
        maxItems: 6,
        reads: [{ path: "src/core.ts" }]
      },
      baseline: {
        reads: [{ path: "README.md" }, { path: "GUIDE.md" }, { path: "src/core.ts" }]
      },
      factChecks: [
        {
          id: "updated-implementation",
          description: "Both workflows should include the updated implementation file.",
          pattern: "updated core logic for benchmark coverage",
          expectedIn: "both"
        }
      ]
    },
    repoRoot
  );

  assert.equal(result.resultValid, true);
  assert.doesNotMatch(result.docu.text, /Stale implementation note/);
  assert.ok(result.docu.estimatedTokens < result.baseline.estimatedTokens);
});

test("cli benchmark tokens renders suite JSON for scenario directories", () => {
  const repoRoot = createBenchmarkRepo("cli-benchmark-repo");
  seedDocu(repoRoot);
  writeScenario(repoRoot, "orientation.json", {
    name: "orientation",
    task: "What should a fresh agent know before working in this repo?",
    docu: {
      maxItems: 6,
      reads: [{ path: "src/core.ts" }]
    },
    baseline: {
      reads: [{ path: "README.md" }, { path: "GUIDE.md" }, { path: "package.json" }, { path: "src/core.ts" }]
    },
    factChecks: [
      {
        id: "purpose",
        description: "Both workflows should include the repo purpose.",
        pattern: "stores compact context for agent workflows",
        expectedIn: "both"
      }
    ]
  });
  writeScenario(repoRoot, "audit.json", {
    name: "audit",
    task: "Audit the implementation details.",
    docu: {
      maxItems: 6,
      reads: [{ path: "src/core.ts" }]
    },
    baseline: {
      reads: [{ path: "README.md" }, { path: "GUIDE.md" }, { path: "package.json" }, { path: "src/core.ts" }]
    },
    factChecks: [
      {
        id: "implementation",
        description: "Both workflows should include the implementation file.",
        pattern: "core logic for benchmark coverage",
        expectedIn: "both"
      }
    ]
  });

  const command = runDocu(repoRoot, ["benchmark", "tokens", "--scenario", "benchmarks/scenarios", "--format", "json"]);
  assert.equal(command.status, 0);

  const output = JSON.parse(command.stdout) as {
    results: Array<{ scenario: { name: string }; docu: { estimatedTokens: number }; baseline: { estimatedTokens: number } }>;
    allResultsValid: boolean;
  };

  assert.equal(output.allResultsValid, true);
  assert.equal(output.results.length, 2);
  assert.ok(output.results.every((item) => item.docu.estimatedTokens < item.baseline.estimatedTokens));
});

test("cli benchmark tokens can write markdown output", () => {
  const repoRoot = createBenchmarkRepo("markdown-benchmark-repo");
  seedDocu(repoRoot);
  writeScenario(repoRoot, "orientation.json", {
    name: "orientation",
    task: "What should a fresh agent know before working in this repo?",
    docu: {
      maxItems: 6,
      reads: [{ path: "src/core.ts" }]
    },
    baseline: {
      reads: [{ path: "README.md" }, { path: "GUIDE.md" }, { path: "package.json" }, { path: "src/core.ts" }]
    },
    factChecks: [
      {
        id: "purpose",
        description: "Both workflows should include the repo purpose.",
        pattern: "stores compact context for agent workflows",
        expectedIn: "both"
      }
    ]
  });

  const outputPath = join(repoRoot, "benchmark-report.md");
  const command = runDocu(repoRoot, [
    "benchmark",
    "tokens",
    "--scenario",
    "benchmarks/scenarios/orientation.json",
    "--format",
    "markdown",
    "--output",
    "benchmark-report.md"
  ]);

  assert.equal(command.status, 0);
  assert.match(command.stdout, /Saved benchmark output/);
  assert.match(readFileSync(outputPath, "utf8"), /# Benchmark Results/);
});
