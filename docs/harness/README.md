# The TraceLayer AI harness (v2)

The harness is a shared process on top of your own AI setup. It doesn't replace your setup.
You keep your own prompts, tools and habits. The harness adds shared roles, commands, skills, two guard hooks,
a run log, a small knowledge base and a folder per task, so anyone can see how a change was questioned, planned,
built, reviewed and tested.

```mermaid
flowchart LR
    T[Ticket<br/>issue / audit finding / text] --> I["/intake<br/>ticket.md"]
    I --> G
    subgraph G["/grill → grill.md"]
        direction TB
        CX[griller: Context<br/>requirement · user flow · files · ADRs] --> Q[griller asks a round]
        Q --> A[answerer: answer · source · score]
        A -->|score ≥ 0.8 and sourced| Q
        A -->|low score · no source · decision| HQ[human list]
    end
    G --> P
    subgraph P["/plan"]
        direction LR
        PL[planner → plan.md] --> PC[plan-challenger → plan-review.md]
        PC -->|must change, max 2 rounds| PL
    end
    P -->|human OK| B
    subgraph B["/build"]
        direction LR
        IM[implementer<br/>small commits] --> RV[review panel<br/>reviewer + security-reviewer<br/>two models → review.md]
        RV -->|must-fix| IM
        RV -->|both clean| TS[tester<br/>tests + Playwright flow<br/>desktop · mobile · before · after]
        TS -->|failures| IM
    end
    B --> S["/ship-task<br/>pr.md + Run summary<br/>knowledge proposal"]
    S --> PR[Pull request]
    PR --> CI[CI: build · lint · pytest · hook tests · UI flows · AI review comment]
    CI --> H{Human merge}
    KB[(docs/knowledge<br/>decisions.md)] -.->|checked first| A
    G -.->|accepted answers| KB
```

`/ship-task` was called `/ship` until 2026-12-04; it was renamed because Claude Code has a built-in `/ship`. Records of earlier runs
(`demo-run.md`, the Nov 25 talk track and presentation, `docs/plans/tl-f001*`, `docs/plans/tl-f003`) keep the old name.

In one line: `intake → grill (context + Q&A with scores) → plan → plan challenge → build (implement, review panel, test) → ship-task → CI AI review → human merge`.

## What changed in v2, and why

| Change | Why |
|---|---|
| **`/grill`** between intake and plan | The planner used to stop on open questions, and most had answers in the repo. Now the griller asks in rounds, the answerer answers from sources with a score, and only real decisions reach a human. |
| **Context step** at the top of `grill.md` | The ticket is lined up with the requirement, the current user flow, the files and the ADRs before any planning. |
| **Plan challenge** | Agents argue about the plan before code exists, when changing it is cheap. |
| **Review panel** on two models | Two independent reads catch more than one. Findings both raise are tagged `[both]`. Only reviewers tick items off. |
| **Guard and Stop hooks** | Written rules get skipped; hooks don't. |
| **Run log** | Time, questions, review rounds, must-fix and tests per step, for every task. |
| **Automated UI flows** | No manual checklists: a Playwright flow per UI change, run locally and in CI, screenshots kept. |
| **Knowledge layer** (`docs/knowledge/`) | Answers and decisions from earlier runs are reused, so each run doesn't rebuild context. |

### Grill scoring rule

| Answer | Goes to |
|---|---|
| score ≥ 0.8 **and** a real source **and** not a product, scope, cost or risk decision | accepted by the agent |
| score < 0.8, or no source, or `needs_human: true` | the human list at the top of `grill.md` |

"No source found" with score 0 is a valid answer. `/plan` refuses to start while a human question is open.

## How to use it with your own tools

| You use | Do this |
|---|---|
| **Claude Code** | Run `/intake <issue>`, then `/grill <id>`, `/plan <id>`, `/build <id>` and `/ship-task <id>`. The subagents, skills and hooks load from `.claude/`. |
| **Devin** | Give it the ticket and say: *"Follow AGENTS.md and docs/harness/playbooks/run-a-task-in-devin.md."* It writes the same `docs/plans/<id>/` files and opens a PR, and CI does the rest. |
| **Argo Helm / Cursor / anything else** | Point it at `AGENTS.md`. For each role, paste the matching `.claude/agents/<role>.md` as the instructions. They're plain markdown. The hooks are plain Python and can be called from any tool that has pre-command hooks. |
| **No agent** | The playbooks work as guides for a human too. |

Start with one playbook from `playbooks/`. You don't need the rest to begin.

## What each file is for

| File | Purpose |
|---|---|
| `AGENTS.md` | Source of truth: repo map, how to run and test, conventions, definition of done |
| `CLAUDE.md` | Points Claude Code to AGENTS.md, plus Claude-only notes |
| `.claude/agents/griller.md` | Context section, decision tree, questions in rounds with a recommended answer |
| `.claude/agents/answerer.md` | Answers from sources only: answer, source, score 0–1, `needs_human` |
| `.claude/agents/planner.md` | Ticket + grill → `plan.md` (goal, scope, steps, risks, test plan). Replies to the challenger. |
| `.claude/agents/plan-challenger.md` | Attacks the plan before code → `plan-review.md` (must change / consider) |
| `.claude/agents/implementer.md` | Follows the plan, commits each step, runs the tests after each one. Never ticks review items. |
| `.claude/agents/reviewer.md` | Panel seat 1: correctness and plan fit. Never edits code. |
| `.claude/agents/security-reviewer.md` | Panel seat 2, on a different model (`sonnet`): tenancy, auth, secrets, PII, injection |
| `.claude/agents/tester.md` | Adds tests, runs the suites and the Playwright UI flow → `test-report.md` |
| `.claude/commands/{intake,grill,plan,build,ship-task}.md` | The five steps of the flow, as slash commands |
| `.claude/hooks/guard.py` | PreToolUse guard on Bash (see below) |
| `.claude/hooks/stop_contract.py` | Stop contract for `/build` and `/ship-task` (see below) |
| `.claude/hooks/runlog.py` | Appends to `docs/harness/runs.jsonl`; prints the Run summary for `pr.md` |
| `.claude/skills/api-endpoint` | How a route is built here: auth, tenancy, schemas, tests |
| `.claude/skills/ui-check` | Playwright flow runner: desktop and mobile, before and after, fails on console errors or broken steps |
| `.claude/skills/security-check` | Secrets, tenancy leaks, authz and log hygiene, using the audit report as the reference |
| `docs/decisions/` | ADRs. `0000-template.md` to copy, `0001-ai-harness.md` for this setup |
| `docs/plans/<id>/` | One folder per task: ticket, grill, plan, plan-review, review (+ raw panel files in `review/`), test-report, ui-flow, screenshots, pr |
| `docs/knowledge/` | Memory layer: domain pages and the decision register the answerer checks first |
| `docs/harness/runs.jsonl` | Run log, one JSON line per step |
| `.github/workflows/ci.yml` | Build, lint and **AI review** (posts the reviewer checklist on the PR) |
| `.github/workflows/test.yml` | Backend pytest against Postgres, frontend typecheck, hook tests, and the PR's UI flows with screenshots as an artifact |
| `docs/harness/playbooks/` | Short, copy-paste guides for common tasks |
| `docs/harness/demo-run.md` | The first real run, step by step |

## Hooks

Both are registered in `.claude/settings.json` (project level, so everyone on the repo gets them) and are plain Python with no dependencies.
Tests: `python3 -m unittest discover -s .claude/hooks -v` (also runs in CI as **Harness hooks**).

**Guard (PreToolUse on Bash).** Blocks the command and tells the agent why, so it picks a safer one:

| Blocked | Still allowed |
|---|---|
| `rm -rf` on a path outside the repo (temp folders are fine) | `rm -rf frontend/.next` |
| force push to main, or while on main | force-with-lease on your own branch |
| `git reset --hard` while on main | `git reset --hard` on a feature branch |
| `DROP TABLE/DATABASE/SCHEMA` or `TRUNCATE` without a `*_test` database in the command | the same against `tracelayer_test` |
| printing a `.env` file, all env vars, a secret variable, or a GitHub token | `cat .env.example`, `[ -n "$SECRET_KEY" ] && echo set` |

It errs on the side of blocking: a command whose text contains SQL like `DROP TABLE` is blocked even inside a heredoc. Write such
text with the editor tool instead.

**Stop contract.** `runlog.py start` marks the active task in `.claude/state/active-task.json` (gitignored). When a `/build` or
`/ship-task` session tries to stop, the hook checks `docs/plans/<id>/` for `ticket.md`, `grill.md`, `plan.md`, `plan-review.md`,
`review.md` with no open must-fix, `test-report.md` (and `pr.md` for ship). If something is missing it blocks **once** and
lists it. The second stop goes through, so nobody gets stuck.

**Turning them off.** For yourself: add `"disableAllHooks": true` to `.claude/settings.local.json` (not committed), or review
them with `/hooks`. For everyone: remove the entry from `.claude/settings.json` in a PR. For the Stop contract on one task only:
delete `.claude/state/active-task.json`.

## Run log

Every command appends one line to `docs/harness/runs.jsonl` through `runlog.py`: task, step, agent, start and end time,
questions asked / auto-answered (with their average score) / sent to the human, review rounds, must-fix per reviewer and how
many both found, tests run and passed. `tokens` and `cost_usd` stay `null` unless Claude Code reported them. We never estimate.
`/ship-task` pastes `runlog.py summary --task <id>` into `pr.md` as the **Run summary**.

## CI secret

The AI review job reads the repo secret **`ANTHROPIC_API_KEY`**. Add it under Settings → Secrets and variables → Actions.
Without it, the job prints a notice and skips, and the PR doesn't fail. The job doesn't run on PRs from forks.

## Credits

We took ideas, not text. All wording here is ours.
- **Matt Pocock's "grill me"** prompt: interview the requester before building, one decision at a time. We added the answerer
  and the score, so most questions are settled from the repo and the human only gets real decisions.
- **gstack**: a review *panel* instead of one reviewer, and hooks that enforce steps the model would otherwise skip.
  Its README reports a panel catching 78.9% of planted bugs against 42.2% for one plain review.
- Team input from the Nov 25 walkthrough: John (line the ticket up with requirements, flows and architecture → the Context step),
  Lisa (agents discuss the plan before implementation → the plan challenge), Nick (a memory layer for bigger projects → `docs/knowledge/`).
