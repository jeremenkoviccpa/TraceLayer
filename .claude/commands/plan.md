---
description: Plan a grilled ticket, have the plan challenger attack it, and show the human the result
argument-hint: <id>
---

Plan `docs/plans/$ARGUMENTS/`.

0. **Gate.** If `docs/plans/$ARGUMENTS/grill.md` is missing, stop and say: run `/grill $ARGUMENTS` first.
   If its `## Open human questions` section has any `- [ ]` item, list those questions and stop. Don't plan on open decisions.
   Then run `python3 .claude/hooks/runlog.py start --task $ARGUMENTS --step plan --agent planner+plan-challenger`.
1. **planner** writes `plan.md` from `ticket.md` and `grill.md`. If it has open questions, show them to me and stop.
2. **plan-challenger** reads `plan.md` and `grill.md` and writes `plan-review.md` (round 1).
3. **planner** replies under every item and updates `plan.md`.
4. **plan-challenger** round 2: ticks what's resolved, adds only what the edits caused. Stop after round 2.
5. Show me:
   - a five-line summary of `plan.md`
   - the counts: must change raised / resolved, consider raised / resolved
   - every item still open, one line each
6. Log it: `python3 .claude/hooks/runlog.py end --task $ARGUMENTS --step plan --agent planner+plan-challenger --review-rounds <rounds> --must-fix plan-challenger=<must-change raised>`.

Wait for my go-ahead before `/build`.
