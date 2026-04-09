# Audit: How Much Better Is `docu` Than Reading The Whole Repo?

## Bottom Line

`docu` is materially better than reading the repo cold for initial orientation, but only moderately better for a thorough audit in a repo this size.

The honest version is:

- For the first 5 to 10 minutes, `docu` is a strong win.
- For a real product or implementation audit, `docu` is a guide rail, not a substitute for code reading.
- In this repo, the biggest gain was sequencing and triage, not total work avoided.
- The biggest risk is stale compressed context. If `docu` is wrong, it can make the wrong answer feel well supported.

## What This Audit Evaluates

This audit is based on a real session in this repo, not a hypothetical workflow.

- Starting condition: no prior chat context about the repo.
- Important caveat: I did not start from literal zero information because this repo already contains [AGENTS.md](../AGENTS.md) and [CLAUDE.md](../CLAUDE.md). Those files are themselves part of the `docu` workflow, so they count as product value, not contamination.
- Task used for the evaluation: identify the next steps for improving the `docu` tool in its own repo.
- Comparison baseline: a pragmatic fresh-agent workflow, not a strawman. That baseline is "read the minimum sensible repo context first, then inspect the relevant code and tests."

That baseline matters. A serious engineer would not blindly read every byte in arbitrary order. They would read orientation docs, inspect the CLI and storage paths, and then verify behavior in tests.

## Repo Surface At Audit Time

These numbers anchor the comparison.

| Surface | Measured size |
| --- | ---: |
| `docu pack --max-items 10` output | 32 lines |
| `README.md` + `AGENTS.md` + `CLAUDE.md` + `package.json` | 252 lines |
| `src/` + `test/` + `skills/` | 2407 lines |
| Repo files excluding `dist/`, `node_modules/`, and lockfile | 22 files |

The compression ratio is real, but it can be misleading if presented without the rest of the story.

- `docu pack` compressed the first-pass context from a few hundred lines of top-level docs to 32 lines.
- It did not remove the need to inspect the code that actually implements ranking, init behavior, exports, and tests.

## What I Actually Did

The real workflow was:

1. Read [AGENTS.md](../AGENTS.md), which explicitly instructed me to use the `docu` skill.
2. Read [skills/docu/SKILL.md](../skills/docu/SKILL.md) and [README.md](../README.md).
3. Run `docu pack` for the current task.
4. Read the skill references: [workflow.md](../skills/docu/references/workflow.md) and [shortcomings.md](../skills/docu/references/shortcomings.md).
5. Inspect the runtime surface in [package.json](../package.json).
6. Read the implementation and tests that mattered:
   - [src/store.ts](../src/store.ts)
   - [src/cli.ts](../src/cli.ts)
   - [src/init.ts](../src/init.ts)
   - [src/browser.ts](../src/browser.ts)
   - [src/render.ts](../src/render.ts)
   - [test/docu-tool.test.ts](../test/docu-tool.test.ts)
7. Run `npm test` and `npm run smoke`.

That is the key reality check: even with `docu`, I still inspected most of the important repo surface before making strong claims.

## What `docu` Gave Me Immediately

On first contact, `docu` gave me the right orientation layer:

- the project purpose
- the runtime stack
- the primary commands
- the continuity workflow for agents
- two durable decisions that matter architecturally
- a recent run summary that explained the latest meaningful improvements
- a compact description of the main remaining gaps

This was genuinely useful. It let me skip several low-value steps:

- guessing what the repo is for
- guessing whether the tool is library-first or CLI-first
- guessing how continuity should be used in this repo
- reconstructing recent project history from commit archaeology or broad file scanning
- inferring the main commands from `package.json`

In other words, `docu` replaced the "rebuild the project story" phase well.

## What `docu` Did Not Replace

`docu` did not remove the need to read source and tests for correctness.

I still had to inspect the actual implementation to answer questions like:

- Is retrieval really heuristic-only, or did recent work already improve it?
- Are `list` and `show` still missing, or are the docs stale?
- How does the pack ranking actually work?
- Is concurrency still fragile, or has the lock behavior already been improved?
- How opinionated is the agent export in practice?

Those answers only came from the code and tests:

- Retrieval weights, tiering, and section quotas live in [src/store.ts](../src/store.ts).
- The actual CLI surface lives in [src/cli.ts](../src/cli.ts).
- The current init behavior lives in [src/init.ts](../src/init.ts).
- The interactive inspection experience lives in [src/browser.ts](../src/browser.ts).
- The real behavior checks live in [test/docu-tool.test.ts](../test/docu-tool.test.ts).

For a serious audit, `docu` was not enough on its own.

## Head-To-Head Comparison

| Dimension | `docu` first | Pragmatic full-repo read | Real verdict |
| --- | --- | --- | --- |
| Initial orientation | Excellent | Fine but noisier | `docu` clearly wins |
| Time to first useful hypothesis | Fast | Medium | `docu` wins |
| Confidence in repo story | Good | Good | roughly tied after docs are read |
| Confidence in implementation claims | Limited until code is read | High once code is read | code still wins |
| Ability to find recent decisions | Strong | Weak without extra digging | `docu` wins |
| Risk of stale context | Concentrated | More distributed | `docu` loses if stale |
| Total work for a deep audit in this repo | Lower, but not dramatically | Higher, but still manageable because repo is small | `docu` helps, not transforms |

The key pattern is simple:

- `docu` is excellent at front-loading context.
- The smaller the repo, the smaller the absolute end-to-end advantage.
- The deeper the task, the more the advantage shifts from "less reading" to "better reading order."

## How Much Better Was It Really?

If the claim is "32 lines instead of 2407 lines," that is technically true and practically incomplete.

The real answer is more nuanced:

- For initial orientation, `docu` was much better. It gave me a compact and mostly accurate first-pass model of the repo.
- For the actual improvement audit, `docu` was moderately better, not dramatically better. I still had to read most of the important implementation and test paths.
- For this repo specifically, I would describe the end-to-end gain as meaningful but not transformative.

Why the advantage was limited here:

- this repo is still small enough to audit directly
- the important logic is concentrated in a few large files
- a trustworthy audit required checking current implementation, not only stored memory

Why the advantage was still real:

- I knew where to look faster
- I knew which decisions were already settled
- I did not waste time reconstructing the recent project story
- I had a better starting hypothesis before opening the big files

If this repo were larger, older, or more active, the same `docu` workflow would likely pay off much more strongly than it does here.

## What `docu` Got Right

- It gave the repo a durable continuity layer instead of forcing a fresh agent to reconstruct context from scratch every time.
- It made the repo's intended workflow explicit through generated bootstrap files such as [AGENTS.md](../AGENTS.md).
- It elevated the decisions that matter: the canonical CLI interface and SQLite as the source of truth.
- It made recent work visible in one place instead of scattering it across docs and code.
- It reduced false starts. I did not waste time wondering whether the repo expected direct library use, wrapper use, or some other workflow.

## What `docu` Got Wrong Or Weak

The biggest weakness was not missing context. It was trust.

The strongest concrete example is the stale self-description in [skills/docu/references/shortcomings.md](../skills/docu/references/shortcomings.md):

- it still says `list` and `show` are missing
- it still says init filtering is a gap
- the current code and tests show those are already implemented

That matters because `docu` is a compression layer. If compressed context is stale, it can make a wrong impression very efficiently.

Other weak points from this audit:

- the project-purpose summary is still somewhat awkward and truncated
- packs explain what was selected, but not why it ranked in
- the retrieval model is still mostly heuristic and section-quota based
- the pack did not tell me which source files were most relevant for the current task
- the tool is better at continuity than at evidence-backed explanation

## Real Verdict

`docu` is absolutely worth using in this repo, but its value is easy to oversell if you ignore the size of the codebase and the depth of the task.

My real verdict is:

- As an orientation and continuity tool, `docu` is good and already useful.
- As a replacement for reading the repo, it is not close.
- As a force multiplier for the next agent in a continuity-heavy repo, it is promising.
- As a system you can blindly trust without checking code, it is not there yet.

The best one-line summary is:

`docu` made me faster and less blind, but it did not let me skip the serious reading.

## Product Implications

This audit points to a clearer roadmap than "make packs better" in the abstract.

The next improvements that would most increase trust and usefulness are:

1. Add correction flows for stored context.
   Bad or stale context should be editable or removable, not just archivable or superseded.

2. Make retrieval more task-aware.
   Packs should understand active run, task chain, or branch context instead of relying mostly on tags, tiers, recency, and term overlap.

3. Show provenance and ranking reasons.
   A pack should make it easier to see why an item appeared and what evidence supports it.

4. Detect and surface stale continuity.
   The tool should make it harder for old "open gaps" documents to survive after the code and tests moved on.

5. Tie continuity to the code paths that matter.
   For implementation tasks, the best next version would not just say "what matters" but also "start by reading these files."

## Final Assessment

Compared with reading the repo cold, `docu` was a real improvement.

Compared with doing a thorough audit of a compact codebase, `docu` was a meaningful assist, not a silver bullet.

That is a good outcome, not a bad one. The tool does not need to replace code reading to be valuable. It does need to stay honest, current, and easy to verify.
