Use the `docu` skill for knowledge management.
Use docu for continuity before substantial planning or editing.

# Agent Context
Generated: 2026-04-09T05:16:21.166Z
Task: What should a fresh agent know before working in this repo?

## Project Facts
- Repo skill for agents: Operational guidance for using docu in this repo lives in skills/docu, including workflow notes, shortcomings, and a helper pack script. [skill, workflow, agents] (pinned, warm)
  Use the docu skill for knowledge management. Fresh agents should consult the skill and a task-specific pack before broad repo exploration.
- Project purpose: docu tool is a repo scoped AI context manager for long running work. It keeps a compact local timeline of runs, pinned project facts, promoted decisions, handoffs, and archived notes so agents do not have to reconstruct the same project history on every new... [overview, init, assisted] (pinned, hot)
  Derived from README.md and meant to replace re-reading the repo overview every run.
- Primary commands: npm run build | npm run test | npm run smoke [commands, workflow, init, assisted] (pinned, hot)
  Useful as a compact developer workflow hint before inspecting package.json in detail.
- Working environment: Node.js project | ES modules | TypeScript | Scripts: build, test, smoke [stack, runtime, init, assisted] (pinned, hot)
  Captured during init so future sessions can recall the baseline stack quickly.
## Operational Handoffs
- Initial workflow handoff: Use docu for continuity before substantial work: inspect a pack, read the relevant code, then capture durable decisions or handoffs at the end. [workflow, handoff, init, assisted] (hot)
  Agent-facing artifacts already exist: AGENTS.md, CLAUDE.md, skills/. Prefer the docu skill and the latest pack before re-reading broad repo context.
## Active Decisions
- Canonical interface is docu: The public interface for this tool should be docu, both for installed usage and for local development in this repo. [cli, workflow, interface] (promoted, warm)
  In this repo, add the repo root to PATH after building so agents and developers can invoke docu directly instead of using raw node dist paths.
- V1 storage engine: Use repo-local SQLite via node:sqlite as the source of truth for compact AI context. [storage, architecture] (promoted, warm)
  The store lives at .docu-tool/docu.sqlite. Exported markdown or agent files are derived artifacts, not the primary store.
## Recent Runs
- Improve docu-first agent UX and assisted init: Implemented a docu-first workflow pass: assisted init drafts, better pack ranking with handoffs, explicit agent directives, list/show inspection, local docu invocation, and renamed the repo skill to docu. [improvement, workflow] (hot)
  Notable details:
  - Agent exports now start with a hard instruction to use the docu skill for knowledge management.
  - The repo can now be used locally through docu after adding the repo root to PATH.
  - Concurrent init commands now wait instead of failing immediately with database lock errors.
## Supporting Context
- Key repo topics: Why this exists | Core model | Install | Use `docu` | CLI [readme, topics, init, assisted] (warm)
  Derived from README headings to show the main topics a future agent may want to inspect.
- Remaining gaps after docu-first pass: The main remaining gaps are smarter project-purpose summarization, edit/delete commands, and stronger task- or branch-scoped retrieval. [evaluation, next-steps] (warm)
  This round fixed agent directives, assisted init drafts, list/show inspection, and lock mitigation. The next pass should focus on cleaner summarization, mutable entry maintenance, and tighter task-aware packs.
- Top-level repo shape: AGENTS.md, CLAUDE.md, docu, LICENSE, package-lock.json, package.json, README.md, skills/ [layout, filesystem, init, assisted] (warm)
  Useful for orienting future runs without re-scanning the repository tree.
- Self-evaluation: strengths: docu-tool already improves subsequent AI runs once a repo has a few pins, one promoted decision, and one handoff entry. [evaluation, strengths] (warm)
  The strongest current value is cheap continuity: one pack replaced re-reading the README, repo tree, and prior planning. Init, add, promote, and pack all felt immediately useful in this repo.