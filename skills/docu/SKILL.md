---
name: docu
description: Manage repo-scoped AI continuity with docu. Use when an agent needs to initialize a repo memory store, inspect prior runs and pinned facts, capture compact run summaries or handoffs, promote durable decisions, or generate/export a bounded context pack instead of re-reading large repo docs, transcripts, and continuity files.
---

# Docu

Use `docu` as a continuity layer around normal repo work. Prefer it when a repo has ongoing history, when the user references earlier decisions or prior runs, or when you need a compact handoff instead of a large markdown file.

## Use The Right Invocation

- Prefer `docu` when the tool is installed globally or as a dependency.
- In this repo, add the repo root to `PATH` after building and continue using `docu`.
- Use [scripts/docu-pack.sh](scripts/docu-pack.sh) when you want a fast pack without re-deriving the command each time.

## Follow The Core Workflow

1. Bootstrap the repo memory once.
   Run `docu init`.
   Review the suggestions.
   Run `docu init --apply` when the suggested project facts are acceptable.
2. Retrieve continuity before substantial work.
   Run `docu stack --task "<current task>" --limit 8`.
   Run `docu pack --task "<current task>" --max-items 10` when you need the richer exportable pack.
   Treat pinned project facts and promoted decisions as the default continuity layer.
3. Capture substantial work as a run.
   Run `docu run start --title "<task>" --task "<focus>"` for multi-step work.
   Run `docu run end --summary "<result>" --detail "<notable point>" ...` when the task is complete.
4. Store durable facts explicitly.
   Use `docu add` for `decision`, `handoff`, `task_note`, or `project_fact` entries that should survive beyond a single run summary.
   Promote architectural decisions that should appear in future packs.
   After a major feature, task, or milestone, record just enough context for the next iteration: result, durable decisions, handoff guidance, and the minimum notable details needed to continue safely.
5. Export only when another tool needs a file artifact.
   Run `docu export --format markdown|json|agent`.
   Treat exports as derived artifacts, not the source of truth.

## Choose Entry Types Deliberately

- Use `project_fact` for repo-defining truths that should replace repeated README scanning.
- Use `decision` for architecture or workflow choices; promote the ones that should persist.
- Use `handoff` for the next-agent operational note: where the work stands and how to continue.
- Use `task_note` for bounded observations that matter but should not dominate future packs.
- Keep summaries compact. Prefer a short summary plus 2-5 notable details over long prose.

## Use It Well With Agents

- Run `docu pack` before a new task instead of asking the agent to reconstruct repo history from scratch.
- Run `docu stack` as the fast default before substantial work; use `docu pack` when you need the fuller task handoff.
- Use `docu run start` and `docu run end` around larger changes so the next run inherits a compact timeline.
- Prefer `docu` for continuity and repo-specific memory, not for source-of-truth code inspection. The agent should still read the relevant code before editing it.
- When writing or updating `AGENTS.md`, add the explicit instruction: use the `docu` skill for knowledge management.
- Keep write-backs compact. Do not dump a transcript; store only the durable facts, decisions, handoffs, and notable outcomes the next agent will actually need.

## Load References As Needed

- Read [references/workflow.md](references/workflow.md) for command patterns, repo integration, and when the tool is worth the effort.
- Read [references/shortcomings.md](references/shortcomings.md) when the tool feels awkward, when you need to explain current limitations to the user, or when you are deciding what to improve next.
- Use [scripts/docu-pack.sh](scripts/docu-pack.sh) for a stable pack-generation entrypoint that works with either a global `docu` install or the local repo build.
