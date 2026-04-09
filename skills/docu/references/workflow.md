# Docu Workflow

## Quick Start

Use this sequence when entering an existing repo that already uses `docu`:

```bash
docu stack --task "What matters before working on <task>?" --limit 8
docu pack --task "What do I need to know before working on <task>?" --max-items 10
```

Use this sequence when the repo has never been initialized:

```bash
docu init
docu init --apply
docu pack --task "What does this repo do and how should I work here?" --max-items 10
```

`docu init --apply` should leave the repo with initial entries plus an `AGENTS.md` file that tells fresh agents to use the `docu` skill for knowledge management.

Use this sequence for a substantial task:

```bash
docu run start --title "Implement <task>" --task "<focus area>" --tag <tag>
# do the real work
docu add --type decision --title "<decision>" --summary "<why it matters>" --tag architecture --promoted
docu run end --summary "<result>" --detail "<notable point>" --detail "<risk or follow-up>"
```

After a major feature, task, or milestone, write back only the durable continuity:

- what changed
- which decisions should persist
- the handoff for the next agent
- the minimum notable details needed to continue safely

## Where It Helps Most

`docu` is strongest when work happens as a sequence of related runs instead of one isolated prompt.

It works well for:

- follow-up tasks in the same repo where the next agent needs the last few decisions
- repos with long-lived architectural choices that should be promoted once and reused often
- work that benefits from concise handoffs instead of full transcripts
- agent workflows where the model should spend its context on the current code change, not on re-learning the repo purpose

It is especially useful for agent sessions that start with a fresh prompt and otherwise have to reconstruct the recent project timeline manually.

## Agent Integration

- run `docu pack` before planning or editing
- run `docu stack` as the fast default before planning or editing
- use `docu pack` when you need the richer task handoff or an exportable context artifact
- use the resulting pack as the continuity layer, then inspect the actual code that matters
- capture the outcome with `run end`, `decision`, or `handoff` entries so the next run inherits the timeline
- export a markdown or agent-oriented file when a pasted or file-based handoff is easier than shell output
- keep entries concise so exported context stays cheaper than replaying a large transcript
- do not treat `docu` as a replacement for reading source
- do treat it as the place to keep compact operational memory: what the repo is, what changed, what was decided, and what the next agent should know

## Commands That Were Comfortable In Practice

These were the commands that felt immediately useful while using `docu` on its own repo:

```bash
docu init --apply
docu add --type decision --title "V1 storage engine" --summary "Use repo-local SQLite via node:sqlite as the source of truth." --tag storage --promoted
docu add --type handoff --title "Agent workflow in this repo" --summary "Use docu at the start and end of substantial work." --tag workflow
docu stack --task "How should an agent work in this repo next?" --limit 8
```

Those commands already produced a better second-run experience than starting from the README and repo tree alone.

## Recommended Operating Habits

- Initialize once, not repeatedly.
- Run `stack` before planning substantial work.
- Run `pack` when you need the fuller export-style context.
- Start and end runs for multi-step work, not for trivial one-liners.
- Promote only the decisions that should survive into future packs.
- Use `handoff` entries when the next agent needs operational guidance rather than architecture.
- Keep entries compact enough that a pack remains obviously cheaper than a raw transcript or a giant `AGENTS.md`.
- When generating `AGENTS.md`, add the top-line directive: use the `docu` skill for knowledge management.
- After major work completes, record just enough continuity for the next iteration rather than summarizing every intermediate step.
