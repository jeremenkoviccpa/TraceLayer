---
description: Check the definition of done, write pr.md with a Run summary, and propose what the run taught the knowledge base
argument-hint: <id>
---

For `docs/plans/$ARGUMENTS/`. Start with `python3 .claude/hooks/runlog.py start --task $ARGUMENTS --step ship --agent main`.

1. Check the definition of done in `AGENTS.md`. Every item needs evidence in the folder: `ticket.md`, `grill.md` (no open
   human questions), `plan.md`, `plan-review.md`, `review.md` (no open must-fix), `test-report.md`, and the UI flow screenshots
   if users can see the change. If any is missing, say which and stop. The Stop contract hook checks the same list.
2. Log the ship step: `python3 .claude/hooks/runlog.py end --task $ARGUMENTS --step ship --agent main`.
3. Write `docs/plans/$ARGUMENTS/pr.md` with:
   - **Summary:** 2–3 sentences
   - **Changelog:** one line, user-facing
   - **PR description:** what changed, why, how it was tested (link `test-report.md` and the screenshots), what the
     grill settled (link `grill.md`), what the plan challenge changed (link `plan-review.md`) and what the panel caught (link `review.md`)
   - **Run summary:** the table from `python3 .claude/hooks/runlog.py summary --task $ARGUMENTS`, pasted as is.
     Tokens and cost show "–" unless Claude Code reported them. Never estimate them.
4. **Knowledge proposal.** Write `docs/plans/$ARGUMENTS/knowledge-proposal.md`: what this run learned that the next run
   should know (a new rule, a corrected page in `docs/knowledge/`, a question that kept coming back), as a diff-style list.
   Don't edit `docs/knowledge/<domain>.md` yourself; show me the proposal and apply it only when I say so.
   (`docs/knowledge/decisions.md` rows from `/grill` and new ADRs are the exception: they are added as they happen.)
5. Don't push or open the PR unless I asked for it. Otherwise print the `gh pr create` command for me to run.
