---
description: Grill the ticket before planning. Context, then rounds of questions answered from sources with scores; only real decisions reach the human. Writes grill.md.
argument-hint: <id>
---

Grill `docs/plans/$ARGUMENTS/ticket.md`. Run `python3 .claude/hooks/runlog.py start --task $ARGUMENTS --step grill --agent griller+answerer` first.

1. **Context.** Run the **griller** subagent. It writes the `## Context` section of `docs/plans/$ARGUMENTS/grill.md` and returns the decision tree and round 1.
2. **Answer.** Pass the round's questions to the **answerer** subagent. It returns one YAML block per question.
3. **Apply the rule** to each answer:
   - **accepted by agent** if `score >= 0.8`, it has a real `source`, and `needs_human: false`
   - otherwise it goes to the **human list**. Keep the answerer's answer as the suggested answer.
4. **Next round.** Send the accepted answers back to the griller. It prunes the tree and asks the next round.
   Questions waiting for the human count as unsettled: the griller doesn't ask anything that depends on them yet.
   Repeat until the griller says the tree is empty, or only human-blocked nodes are left.
5. **Write `docs/plans/$ARGUMENTS/grill.md`** in this order:
   - `## Open human questions`: one `- [ ] Qx.y — question — suggested: ... (score, why it came to you)` per item. "none" if empty.
   - `## Context` (from step 1)
   - `## Decision tree`: nodes with status (settled / waiting for human)
   - `## Q&A`: one table, columns `# | Question | Recommended | Answer | Source | Score | Accepted by`
     (`agent` or `human`)
   - `## Totals`: questions asked, auto-answered (and their average score), sent to the human
6. **Ask the human** the open questions in one short numbered list, and stop. When they answer, record each answer in the
   table with `Accepted by: human`, tick it in `## Open human questions`, and run step 4 again for anything it unblocked.
7. **Knowledge.** Append every accepted answer (agent or human) to `docs/knowledge/decisions.md` as a new row:
   question, answer, source, date, task id. Skip it if an existing row already says the same thing.
8. **Log it:** `python3 .claude/hooks/runlog.py end --task $ARGUMENTS --step grill --agent griller+answerer --asked N --auto-answered N --to-human N --avg-score X`.

`/plan` refuses to start while `## Open human questions` has an unticked box.
