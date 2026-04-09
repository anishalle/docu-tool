import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { openWorkspace } from "../src/index.js";

const tempDirectories: string[] = [];

afterEach(() => {
  while (tempDirectories.length > 0) {
    const directory = tempDirectories.pop();

    if (directory) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

function createRepo(name = "sample-repo"): string {
  const directory = mkdtempSync(join(tmpdir(), "docu-tool-"));
  tempDirectories.push(directory);
  mkdirSync(join(directory, ".git"));
  writeFileSync(
    join(directory, "README.md"),
    `# ${name}\n\n${name} keeps track of compact context for AI sessions.\n\n## Usage\nUse the CLI to inspect prior runs.\n`,
    "utf8"
  );
  return directory;
}

function runGit(repoRoot: string, args: string[]) {
  const result = spawnSync("git", ["-C", repoRoot, ...args], {
    encoding: "utf8"
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result;
}

function createGitRepo(name = "git-repo"): string {
  const directory = createRepo(name);
  rmSync(join(directory, ".git"), { recursive: true, force: true });
  runGit(directory, ["init"]);
  runGit(directory, ["config", "user.name", "Docu Test"]);
  runGit(directory, ["config", "user.email", "docu@example.com"]);
  runGit(directory, ["add", "README.md"]);
  runGit(directory, ["commit", "-m", "Initial commit"]);
  return directory;
}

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

function runDocuAsync(repoRoot: string, args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn("docu", args, {
      cwd: repoRoot,
      env: docuEnv(),
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });

    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });

    child.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

test("init filters generated directories and assisted mode adds richer drafts", () => {
  const repoRoot = createRepo("init-repo");
  mkdirSync(join(repoRoot, "src"));
  mkdirSync(join(repoRoot, "skills"));
  mkdirSync(join(repoRoot, "dist"));
  mkdirSync(join(repoRoot, "node_modules"));
  writeFileSync(
    join(repoRoot, "package.json"),
    JSON.stringify(
      {
        name: "init-repo",
        type: "module",
        scripts: {
          build: "tsc -p tsconfig.json",
          test: "node --test"
        },
        devDependencies: {
          typescript: "^6.0.0"
        }
      },
      null,
      2
    ),
    "utf8"
  );

  const workspace = openWorkspace(repoRoot);
  const assisted = workspace.init({ mode: "assisted" });
  assert.ok(assisted.suggestions.length >= 5);
  assert.ok(assisted.suggestions.some((suggestion) => suggestion.type === "handoff"));
  assert.ok(assisted.suggestions.some((suggestion) => suggestion.title === "Primary commands"));
  const repoShape = assisted.suggestions.find((suggestion) => suggestion.title === "Top-level repo shape");
  assert.ok(repoShape);
  assert.doesNotMatch(repoShape?.summary ?? "", /dist\/|node_modules\//);

  const applied = workspace.init({ mode: "assisted", apply: true });
  assert.ok(applied.applied.some((entry) => entry.type === "handoff"));
  const purposeEntry = applied.applied.find((entry) => entry.title === "Project purpose");
  assert.deepEqual(purposeEntry?.sourcePaths, ["README.md"]);
  const commandsEntry = applied.applied.find((entry) => entry.title === "Primary commands");
  assert.deepEqual(commandsEntry?.sourcePaths, ["package.json"]);
  workspace.close();
});

test("cli init --apply creates AGENTS.md with the docu skill directive", () => {
  const repoRoot = createRepo("init-cli-repo");
  writeFileSync(
    join(repoRoot, "package.json"),
    JSON.stringify(
      {
        name: "init-cli-repo",
        scripts: {
          build: "echo build"
        }
      },
      null,
      2
    ),
    "utf8"
  );

  const initCommand = runDocu(repoRoot, ["init", "--apply", "--mode", "assisted"]);
  assert.equal(initCommand.status, 0);
  assert.match(initCommand.stdout, /Created or refreshed/);

  const agentsPath = join(repoRoot, "AGENTS.md");
  const agentsContent = readFileSync(agentsPath, "utf8");
  assert.match(agentsContent, /^Use the `docu` skill for knowledge management\./);
  assert.match(agentsContent, /After a major feature, task, or milestone, update docu/);
});

test("runs create run summaries and packs prioritize handoffs and decisions", () => {
  const repoRoot = createRepo("pack-repo");
  const workspace = openWorkspace(repoRoot);
  workspace.addEntry({
    type: "project_fact",
    title: "Project purpose",
    summary: "Docu keeps compact continuity.",
    tags: ["overview"],
    tier: "hot",
    pinned: true
  });
  workspace.addEntry({
    type: "handoff",
    title: "Next agent handoff",
    summary: "Inspect retrieval before adding more UI.",
    tags: ["workflow"],
    tier: "hot"
  });
  const decision = workspace.addEntry({
    type: "decision",
    title: "Use SQLite",
    summary: "SQLite is the source of truth for local context.",
    tags: ["storage"],
    tier: "warm"
  });
  workspace.promoteEntry(decision.id);
  workspace.addEntry({
    type: "task_note",
    title: "Legacy note",
    summary: "Old note that should not dominate packs.",
    tier: "cold",
    tags: ["legacy"]
  });

  const pack = workspace.generatePack({ task: "what should the next agent do", maxItems: 6 });
  assert.match(pack.text, /Operational Handoffs/);
  assert.match(pack.text, /Next agent handoff/);
  assert.match(pack.text, /Use SQLite/);
  assert.doesNotMatch(pack.text, /Legacy note/);
  workspace.close();
});

test("working stack keeps a bounded, reason-labeled working set", () => {
  const repoRoot = createRepo("stack-repo");
  const workspace = openWorkspace(repoRoot);
  workspace.addEntry({
    type: "project_fact",
    title: "Project purpose",
    summary: "Docu keeps compact continuity.",
    tags: ["overview"],
    tier: "hot",
    pinned: true
  });
  workspace.addEntry({
    type: "handoff",
    title: "Next agent handoff",
    summary: "Inspect retrieval before adding more UI.",
    tags: ["workflow"],
    tier: "hot"
  });
  const decision = workspace.addEntry({
    type: "decision",
    title: "Use SQLite",
    summary: "SQLite is the source of truth for local context.",
    tags: ["storage"],
    tier: "warm"
  });
  workspace.promoteEntry(decision.id);
  const activeRun = workspace.startRun({
    title: "Tune the working stack",
    task: "task aware retrieval",
    tags: ["retrieval"]
  });
  workspace.addEntry({
    runId: activeRun.id,
    type: "task_note",
    title: "Active work note",
    summary: "Adjust ranking around the active run.",
    tags: ["retrieval"],
    tier: "warm"
  });
  workspace.addEntry({
    type: "task_note",
    title: "Archived note",
    summary: "Should stay out of the default stack.",
    tags: ["legacy"],
    tier: "cold"
  });

  const stack = workspace.generateStack({ limit: 4 });
  assert.equal(stack.items.length, 4);
  assert.match(stack.text, /# Working Stack/);
  assert.match(stack.text, /why:/);

  const pinnedFact = stack.items.find((item) => item.entry.title === "Project purpose");
  assert.ok(pinnedFact);
  assert.ok(pinnedFact.reasons.includes("pinned"));

  const handoff = stack.items.find((item) => item.entry.title === "Next agent handoff");
  assert.ok(handoff);
  assert.ok(handoff.reasons.includes("recent-handoff"));

  const promotedDecision = stack.items.find((item) => item.entry.title === "Use SQLite");
  assert.ok(promotedDecision);
  assert.ok(promotedDecision.reasons.includes("promoted"));

  const activeNote = stack.items.find((item) => item.entry.title === "Active work note");
  assert.ok(activeNote);
  assert.ok(activeNote.reasons.includes("active-run"));
  assert.doesNotMatch(stack.text, /Archived note/);

  workspace.close();
});

test("working stack task matching reranks results without acting as a strict filter", () => {
  const repoRoot = createRepo("task-stack-repo");
  const workspace = openWorkspace(repoRoot);
  workspace.addEntry({
    type: "task_note",
    title: "Ranking follow-up",
    summary: "Improve task aware retrieval and ranking output.",
    tags: ["retrieval"],
    tier: "warm"
  });
  workspace.addEntry({
    type: "task_note",
    title: "Copy polish",
    summary: "Tighten wording in the CLI help text.",
    tags: ["docs"],
    tier: "warm"
  });

  const stack = workspace.generateStack({ task: "retrieval ranking", limit: 2 });
  assert.equal(stack.items.length, 2);
  assert.equal(stack.items[0]?.entry.title, "Ranking follow-up");
  assert.ok(stack.items[0]?.reasons.includes("task-match"));
  assert.ok(stack.items.some((item) => item.entry.title === "Copy polish"));

  workspace.close();
});

test("agent export includes the top-line docu skill directive", () => {
  const repoRoot = createRepo("export-repo");
  const workspace = openWorkspace(repoRoot);
  workspace.addEntry({
    type: "project_fact",
    title: "Project purpose",
    summary: "Exports context packs for agents.",
    tier: "hot",
    pinned: true,
    tags: ["overview"]
  });

  const agentPath = join(repoRoot, "AGENTS.md");
  const jsonPath = join(repoRoot, "context.json");
  workspace.exportContext({ format: "agent", outputPath: agentPath });
  workspace.exportContext({ format: "json", outputPath: jsonPath });

  assert.match(readFileSync(agentPath, "utf8"), /^Use the `docu` skill for knowledge management\./);
  assert.equal(JSON.parse(readFileSync(jsonPath, "utf8")).sections[0].title, "Project Facts");
  workspace.close();
});

test("cli list and show expose stored runs and entries through the docu command", () => {
  const repoRoot = createRepo("cli-repo");
  const workspace = openWorkspace(repoRoot);
  const entry = workspace.addEntry({
    type: "project_fact",
    title: "Project purpose",
    summary: "CLI test fixture",
    tier: "hot",
    pinned: true
  });
  const run = workspace.startRun({
    title: "Capture CLI workflow",
    task: "inspection"
  });
  workspace.endRun({
    runId: run.id,
    summary: "Documented list and show commands."
  });
  workspace.close();

  const listEntries = runDocu(repoRoot, ["list", "entries"]);
  assert.equal(listEntries.status, 0);
  assert.match(listEntries.stdout, /Project purpose/);

  const showEntry = runDocu(repoRoot, ["show", entry.id]);
  assert.equal(showEntry.status, 0);
  assert.match(showEntry.stdout, /ID:/);
  assert.match(showEntry.stdout, /Type: project_fact/);

  const listRuns = runDocu(repoRoot, ["list", "runs"]);
  assert.equal(listRuns.status, 0);
  assert.match(listRuns.stdout, /Capture CLI workflow/);
});

test("cli stack exposes the working set in text and json formats", () => {
  const repoRoot = createRepo("cli-stack-repo");
  const workspace = openWorkspace(repoRoot);
  workspace.addEntry({
    type: "project_fact",
    title: "Project purpose",
    summary: "CLI stack fixture",
    tier: "hot",
    pinned: true
  });
  workspace.addEntry({
    type: "handoff",
    title: "Stack handoff",
    summary: "Use the working stack before broad repo exploration.",
    tier: "hot"
  });
  workspace.close();

  const stackText = runDocu(repoRoot, ["stack", "--limit", "3"]);
  assert.equal(stackText.status, 0);
  assert.match(stackText.stdout, /# Working Stack/);
  assert.match(stackText.stdout, /why:/);

  const stackJson = runDocu(repoRoot, ["stack", "--json", "--limit", "3"]);
  assert.equal(stackJson.status, 0);
  const output = JSON.parse(stackJson.stdout) as {
    items: Array<{ entry: { title: string }; reasons: string[] }>;
  };
  assert.ok(output.items.some((item) => item.entry.title === "Project purpose"));
  assert.ok(output.items.every((item) => item.reasons.length > 0));
});

test("working stack includes cold entries only when requested", () => {
  const repoRoot = createRepo("stack-cold-repo");
  const workspace = openWorkspace(repoRoot);
  workspace.addEntry({
    type: "task_note",
    title: "Cold note",
    summary: "Only appears when cold entries are included.",
    tier: "cold"
  });

  const defaultStack = workspace.generateStack({ limit: 3 });
  assert.equal(defaultStack.items.length, 0);

  const coldStack = workspace.generateStack({ limit: 3, includeCold: true });
  assert.equal(coldStack.items[0]?.entry.title, "Cold note");

  workspace.close();
});

test("entries linked to changed files are flagged stale and stale-full items drop out of default retrieval", () => {
  const repoRoot = createGitRepo("stale-repo");
  mkdirSync(join(repoRoot, "src"));
  writeFileSync(join(repoRoot, "src", "core.ts"), "export const core = 'v1';\n", "utf8");
  runGit(repoRoot, ["add", "src/core.ts"]);
  runGit(repoRoot, ["commit", "-m", "Add core file"]);

  const workspace = openWorkspace(repoRoot);
  const readmeFact = workspace.addEntry({
    type: "project_fact",
    title: "Readme summary",
    summary: "Tracks the README state.",
    pinned: true,
    tier: "hot",
    sourcePaths: ["README.md"]
  });
  const codeNote = workspace.addEntry({
    type: "task_note",
    title: "Core implementation note",
    summary: "Tracks the core implementation state.",
    tier: "warm",
    sourcePaths: ["src/core.ts"]
  });

  writeFileSync(join(repoRoot, "README.md"), "# stale-repo\n\nUpdated README context.\n", "utf8");
  writeFileSync(join(repoRoot, "src", "core.ts"), "export const core = 'v2';\n", "utf8");

  const staleFact = workspace.getEntry(readmeFact.id);
  assert.equal(staleFact.trustStatus, "stale_partial");
  assert.equal(staleFact.staleReason, "git_changed_source_path");

  const staleCodeNote = workspace.getEntry(codeNote.id);
  assert.equal(staleCodeNote.trustStatus, "stale_full");

  const pack = workspace.generatePack({ task: "implementation", maxItems: 6 });
  assert.match(pack.text, /Readme summary/);
  assert.match(pack.text, /stale-partial/);
  assert.doesNotMatch(pack.text, /Core implementation note/);
  workspace.close();
});

test("run summaries and active-run notes inherit git provenance automatically", () => {
  const repoRoot = createGitRepo("run-provenance-repo");
  mkdirSync(join(repoRoot, "src"));
  writeFileSync(join(repoRoot, "src", "core.ts"), "export const core = 'v1';\n", "utf8");
  runGit(repoRoot, ["add", "src/core.ts"]);
  runGit(repoRoot, ["commit", "-m", "Add tracked core file"]);

  const workspace = openWorkspace(repoRoot);
  const run = workspace.startRun({
    title: "Update core",
    task: "core changes"
  });

  writeFileSync(join(repoRoot, "src", "core.ts"), "export const core = 'v2';\n", "utf8");

  const note = workspace.addEntry({
    type: "task_note",
    title: "Implementation note",
    summary: "Tracks the current core work."
  });
  assert.equal(note.runId, run.id);
  assert.deepEqual(note.sourcePaths, ["src/core.ts"]);

  const result = workspace.endRun({
    runId: run.id,
    summary: "Updated the core implementation."
  });
  assert.deepEqual(result.run.gitChangedPaths, ["src/core.ts"]);
  assert.deepEqual(result.summaryEntry.sourcePaths, ["src/core.ts"]);
  workspace.close();
});

test("cli show exposes trust and provenance details for stale entries", () => {
  const repoRoot = createGitRepo("cli-stale-repo");
  const workspace = openWorkspace(repoRoot);
  const entry = workspace.addEntry({
    type: "project_fact",
    title: "CLI stale fact",
    summary: "Tracks README trust.",
    sourcePaths: ["README.md"],
    pinned: true,
    tier: "hot"
  });
  workspace.close();

  writeFileSync(join(repoRoot, "README.md"), "# cli-stale-repo\n\nChanged README.\n", "utf8");

  const showEntry = runDocu(repoRoot, ["show", entry.id]);
  assert.equal(showEntry.status, 0);
  assert.match(showEntry.stdout, /Trust: stale_partial/);
  assert.match(showEntry.stdout, /Source paths: README.md/);
  assert.match(showEntry.stdout, /Stale reason: git_changed_source_path/);
});

test("concurrent init commands wait instead of failing immediately with a lock error", async () => {
  const repoRoot = createRepo("lock-repo");
  writeFileSync(
    join(repoRoot, "package.json"),
    JSON.stringify(
      {
        name: "lock-repo",
        scripts: {
          build: "echo build"
        }
      },
      null,
      2
    ),
    "utf8"
  );

  const [first, second] = await Promise.all([
    runDocuAsync(repoRoot, ["init", "--apply", "--mode", "assisted"]),
    runDocuAsync(repoRoot, ["init", "--apply", "--mode", "assisted"])
  ]);

  assert.equal(first.code, 0);
  assert.equal(second.code, 0);
  assert.doesNotMatch(first.stderr, /database is locked/);
  assert.doesNotMatch(second.stderr, /database is locked/);
});
