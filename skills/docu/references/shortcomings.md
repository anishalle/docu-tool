# Current Shortcomings And Change Targets

## What Works

- `init --apply` gives a useful first pass for repo purpose, stack, and top-level shape.
- Promoted decisions improve later packs immediately.
- A single `handoff` entry materially improves the next-run prompt quality.
- `pack` is already good at replacing repeated README, skill, and tree re-scans for follow-up work.
- The local SQLite store makes the tool easy to adopt in a Node workflow without extra services.

## What Does Not Work Well Yet

- The biggest remaining trust gap is stale continuity refresh. Git-aware provenance can now flag stale entries, but the tool still does not regenerate or reconcile them automatically.
- `browse` is still lightweight. It now benefits from the same underlying trust metadata as `list`, `show`, `stack`, and `pack`, but it is not yet a rich inspection workflow.
- The tool still does not expose an easy way to edit or delete entries after creation.
- The retrieval model is still heuristic after stale filtering. It works better now that stale entries can be demoted or excluded, but deeper topical retrieval will still need task or branch scoping and eventually better ranking.
- `docu add` now inherits active-run provenance automatically, but stale refresh is still conservative and does not rewrite summaries for you.
- The exported `agent` format needs to stay opinionated enough to direct fresh agents toward the `docu` skill, while still being reusable across bootstrap files.
- `node:sqlite` still emits an experimental warning in current Node releases.

## What I Am Comfortable Using Right Now

- bootstrapping a repo with `init --apply`
- adding durable `decision`, `handoff`, and `project_fact` entries
- generating compact packs for a fresh agent prompt
- exporting markdown or JSON snapshots when a file artifact is needed

## What Needs Changing Next

- Improve README summarization so the project-purpose pin is cleaner and less truncated.
- Add update/delete commands so stored context can be corrected instead of only appended.
- Add task or branch scoping so packs can follow a chain of related work more precisely.
- Add a targeted refresh path that can intelligently re-read changed files and replace stale summaries when provenance is narrow enough.
- Add better concurrent access behavior or a clearer lock/retry strategy.
- Add stronger export templates for agent bootstrap files while keeping them model-agnostic.

## Where The Tool Excels In Subsequent Responses

The tool starts paying off once a repo has a few good pins and 2-5 durable entries. At that point, the next agent can ask:

- what this repo is
- what the current workflow should be
- which architectural decisions matter
- what changed recently

and get those answers in one compact pack instead of reconstructing them from scratch. That is the strongest current value proposition.
