Use the `docu` skill for knowledge management.
Use docu for continuity before substantial planning or editing.
After a major feature, task, or milestone, update docu with only the durable decisions, handoffs, and notable results the next agent will need.

# Agent Context
Generated: 2026-04-09T06:01:04.028Z
Task: What should a fresh agent know before working in this repo?

## Project Facts
- Repo skill for agents: Operational guidance for using docu in this repo lives in skills/docu, including workflow notes, shortcomings, and a helper pack script. [skill, workflow, agents] (pinned, warm)
  Use the docu skill for knowledge management. Fresh agents should consult the skill and a task-specific pack before broad repo exploration.
- Primary commands: npm run build | npm run test | npm run smoke [commands, workflow, init, assisted] (pinned, hot)
  Useful as a compact developer workflow hint before inspecting package.json in detail.
- Project purpose: docu tool is a repo scoped AI context manager for long running work. It keeps a compact local timeline of runs, pinned project facts, promoted decisions, handoffs, and archived notes so agents do not have to reconstruct the same project history on every new... [overview, init, assisted] (pinned, hot)
  Derived from README.md and meant to replace re-reading the repo overview every run.
- Working environment: Node.js project | ES modules | TypeScript | Scripts: build, test, smoke [stack, runtime, init, assisted] (pinned, hot)
  Captured during init so future sessions can recall the baseline stack quickly.
## Operational Handoffs
- Next step after working stack: The top-of-funnel workflow now starts with docu stack; the next product pass should focus on correction flows and stronger provenance so users can trust and fix continuity. [workflow, handoff, trust] (warm)
- Initial workflow handoff: Use docu for continuity before substantial work: inspect a pack, read the relevant code, then capture durable decisions or handoffs at the end. [workflow, handoff, init, assisted] (hot)
  Agent-facing artifacts already exist: AGENTS.md, CLAUDE.md, skills/. Prefer the docu skill and the latest pack before re-reading broad repo context.
## Active Decisions
- Working stack is the default continuity surface: Expose a fixed-size automatically ranked working stack through docu stack and browse, while keeping full SQLite history and pack exports behind it. [workflow, retrieval, ux] (promoted, warm)
- Canonical interface is docu: The public interface for this tool should be docu, both for installed usage and for local development in this repo. [cli, workflow, interface] (promoted, warm)
  In this repo, add the repo root to PATH after building so agents and developers can invoke docu directly instead of using raw node dist paths.
- Benchmark token savings use a Codex prompt proxy: The benchmark framework measures Codex-style token savings offline by assembling workflow inputs and estimating prompt tokens with a deterministic chars-per-token proxy, rather than calling a live model API. [benchmark, tokens, codex] (promoted, warm)
  Implemented a reusable benchmark library plus CLI command: docu benchmark tokens. Scenarios are explicit JSON fixtures that define the task, the docu workflow inputs, the baseline workflow inputs, and required fact checks. Result validity depends on keeping required facts, not only on reducing tokens. Built-in scenarios for this repo currently report valid savings of 7.24% total, with orientation showing the largest improvement and implementation audit showing the smallest.
## Recent Runs
- Improve docu-first agent UX and assisted init: Implemented a docu-first workflow pass: assisted init drafts, better pack ranking with handoffs, explicit agent directives, list/show inspection, local docu invocation, and renamed the repo skill to docu. [improvement, workflow] (hot)
  Notable details:
  - Agent exports now start with a hard instruction to use the docu skill for knowledge management.
  - The repo can now be used locally through docu after adding the repo root to PATH.
  - Concurrent init commands now wait instead of failing immediately with database lock errors.
## Supporting Context
- Remaining gaps after docu-first pass: The main remaining gaps are smarter project-purpose summarization, edit/delete commands, and stronger task- or branch-scoped retrieval. [evaluation, next-steps] (warm)
  This round fixed agent directives, assisted init drafts, list/show inspection, and lock mitigation. The next pass should focus on cleaner summarization, mutable entry maintenance, and tighter task-aware packs.
- Improvement priorities after repo self-test: Next work should focus on mutability, task-aware retrieval, richer run-linked capture, and better browse/export polish. [evaluation, roadmap, handoff] (warm)
  Verified current state with npm test and npm run smoke. Recent improvements already landed: init filtering, assisted init, list/show, AGENTS export, and basic lock waiting. Highest-value remaining gaps are: 1) edit/delete flows for entries and runs so bad context can be corrected, 2) stronger retrieval beyond heuristic term overlap, including task or branch scoping, 3) ergonomic attachment of notes and decisions to the active run, 4) richer inspection and browse surfaces, and 5) cleanup of stale shortcomings docs so packs do not describe solved problems as open issues.