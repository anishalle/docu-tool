# docu-tool

`docu-tool` is a repo-scoped AI context manager for long-running work. It keeps a compact local timeline of runs, pinned project facts, promoted decisions, handoffs, and archived notes so agents do not have to reconstruct the same project history on every new task.

The v1 implementation is:

- TypeScript-first
- SQLite-backed with Node `22+`
- CLI-driven with a reusable library core
- Local-first and repo-scoped
- Designed around bounded retrieval instead of giant markdown dumps

## Why this exists

CLI agents are good at the current prompt and bad at continuity. After a few tasks, the burden shifts back to the user:

- re-explain the project
- re-state decisions
- find the last useful run
- carry forward just enough context without blowing the token budget

`docu-tool` spreads that cost over time. Every run can leave behind a small structured memory instead of forcing the next run to infer everything from docs, transcripts, or giant instruction files.

## Core model

- Each repo gets a local SQLite store at `.docu-tool/docu.sqlite`.
- Entries are typed: `project_fact`, `run_summary`, `decision`, `task_note`, `handoff`, `pin`.
- Entries live in retrieval tiers: `hot`, `warm`, `cold`.
- Entries can carry source-path provenance so `docu` can detect when later Git changes make them stale.
- Default retrieval automatically downranks or excludes stale entries instead of requiring manual cleanup commands.
- Pinned project facts are always eligible for context packs.
- Runs are summaries, not transcripts.
- Cold entries are stored but excluded from default packs.

## Install

```bash
npm install
npm run build
```

Node `25.x` works well for local development. `node:sqlite` still emits an experimental warning in current Node releases, which is expected.

## Use `docu`

`docu` is the canonical interface for this tool.

- When the package is installed globally or through a project dependency, use `docu`.
- In this repo during local development, add the repo root to your `PATH` after building:

```bash
export PATH="$PWD:$PATH"
docu --help
```

## CLI

```bash
docu init
docu init --apply
docu init --mode assisted

docu stack --task "What matters for this task?" --limit 8

docu add --type decision --title "Use SQLite" --summary "SQLite is the local source of truth." --tag storage --source-path src/store.ts

docu run start --title "Implement pack generation" --task "retrieval heuristics"
docu run end --summary "Added score-based ranking." --detail "Pinned facts always stay in the pack"

docu list entries
docu list runs
docu show <entry-or-run-id>

docu browse

docu pack --task "storage design"
docu benchmark tokens --scenario benchmarks/scenarios --format table
docu export --format markdown --output ./docu-context.md
docu export --format agent --output ./AGENTS.md
```

## Agent Workflow

Use `docu-tool` as the continuity layer before a new agent task:

```bash
docu stack --task "What matters before working on <task>?" --limit 8
```

Use `docu pack` when you need the richer export-oriented context pack:

```bash
docu pack --task "What do I need to know before working on <task>?" --max-items 10
```

For larger tasks, capture the work as a run and promote any durable decisions:

```bash
docu run start --title "Implement <task>" --task "<focus>"
# do the work
docu add --type decision --title "<decision>" --summary "<why it matters>" --promoted
docu run end --summary "<result>" --detail "<notable point>"
```

When `source-path` provenance or init-derived file provenance is available, `docu` automatically checks Git state during `stack`, `pack`, and `show`. Fresh context stays ranked normally, `stale_partial` entries remain visible but are downranked, and tightly coupled stale implementation notes or run summaries drop out of default retrieval.

This repo also contains a versioned `docu` skill at [SKILL.md](/Users/ani/workspaces/github.com/anishalle/docu-tool/skills/docu/SKILL.md) plus supporting references and scripts. Use that skill when an agent needs the practical workflow, the known shortcomings, or the helper command for generating compact packs.

Generated agent exports should begin with a hard directive to use the `docu` skill for knowledge management. That line is intentional: it lets fresh agents discover the continuity workflow without the user prompting it manually.

`docu init --apply` should also create or refresh `AGENTS.md` so a fresh agent entering the repo has an immediate bootstrap path into the `docu` skill and the current continuity pack.

## Benchmark Token Savings

This repo includes an offline benchmark framework for estimating Codex-style prompt savings when using `docu` versus a pragmatic non-`docu` baseline.

The benchmark is intentionally a prompt-size proxy, not a live API meter:

- it assembles the exact workflow context for each side of the comparison
- it estimates prompt tokens with a deterministic Codex proxy estimator
- it checks required facts so "saving tokens by dropping needed context" does not count as a win

Run the built-in scenarios for this repo:

```bash
npm run benchmark
```

Or invoke the CLI directly:

```bash
docu benchmark tokens --scenario benchmarks/scenarios --format table
docu benchmark tokens --scenario benchmarks/scenarios/orientation.json --format json --include-text
```

Scenario files live under `benchmarks/scenarios/` and define:

- the task
- the `docu` workflow inputs
- the baseline workflow inputs
- required fact checks

This framework measures potential prompt-input savings for Codex-style work. It does not prove answer quality, total session-token savings, or production billing equivalence.

## Library usage

```ts
import { openWorkspace } from "docu-tool";

const workspace = openWorkspace(process.cwd());

workspace.addEntry({
  type: "project_fact",
  title: "Project purpose",
  summary: "Docu-tool stores compact continuity for AI sessions.",
  tier: "hot",
  pinned: true
});

const stack = workspace.generateStack({ task: "where are we on retrieval?" });
console.log(stack.text);

workspace.close();
```

## Development

```bash
npm run build
npm test
```

The test suite covers:

- init suggestions and pin application
- run capture and run summary generation
- pack retrieval behavior
- markdown/json export
- CLI smoke behavior
