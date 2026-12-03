---
description: Implement the plan, review it with a two-model panel, fix until both reviewers are clean, then test
argument-hint: <id>
---

Build `docs/plans/$ARGUMENTS/`. Start with `python3 .claude/hooks/runlog.py start --task $ARGUMENTS --step build --agent implementer+panel+tester`.
The Stop contract hook holds you to the definition of done for this task until the step ends.

0. **Baseline:** run the backend tests and lint on the starting commit. If they're already red, stop and tell me. Don't build on a red base.
1. **implementer** follows `plan.md`, committing after each step.
2. **Review panel.** Run **reviewer** and **security-reviewer** in parallel on the same diff. Each writes
   `review/<name>-r<round>.md`. Then merge both into `docs/plans/$ARGUMENTS/review.md`:
   - one `## Must-fix` and one `## Nice-to-have` list; tag each item `[reviewer]`, `[security]`, or `[both]`
     when both raised the same problem (same place, same cause; keep the clearer wording and both file:lines)
   - `## Verdict`: clean only when both reviewers say clean
   - `## Panel`: must-fix count per reviewer and how many were `[both]`
3. If `review.md` has open must-fix items, the **implementer** fixes them and writes what it changed under `## Fixes`.
   It never ticks boxes. Then run the panel again (round 2, 3): each reviewer re-checks its own items and anything new,
   and **only the reviewer that raised an item ticks it** (`[both]` needs both). Stop after 3 rounds and ask me.
4. **tester** adds the tests, runs the suites and the automated `ui-check` flow (Playwright, desktop and mobile, before and after),
   and writes `test-report.md`. No manual checklists.
5. If tests fail, send the failures to the implementer, then repeat steps 2–4.
6. Log it: `python3 .claude/hooks/runlog.py end --task $ARGUMENTS --step build --agent implementer+panel+tester --review-rounds N --must-fix reviewer=N security-reviewer=N --both N --tests-run N --tests-passed N`.

At the end, give me one line per step: who did what, how many review rounds it took, and must-fix per reviewer.
