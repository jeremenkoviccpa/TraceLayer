#!/usr/bin/env python3
"""Stop contract: a /build or /ship-task session can't stop while its task folder is incomplete.

`runlog.py start` writes .claude/state/active-task.json with the task id and step. When the
session tries to stop during a build or ship step (/build or /ship-task), we check docs/plans/<id>/ against the
definition of done in AGENTS.md. If something is missing we block once (exit 2) and say what.
The second stop attempt goes through, so a human is never stuck in a loop. The marker is never deleted
here (runlog.py needs its start time); the next runlog.py start replaces it.

Turn it off: remove the Stop entry from .claude/settings.json (see docs/harness/README.md).
"""

from __future__ import annotations

import json
import os
import re
import sys

# runlog step name -> slash command (the step stays "ship" so runs.jsonl stays comparable)
COMMAND = {"build": "/build", "ship": "/ship-task"}

REQUIRED = {
    "build": ["ticket.md", "grill.md", "plan.md", "plan-review.md", "review.md", "test-report.md"],
    "ship": ["ticket.md", "grill.md", "plan.md", "plan-review.md", "review.md", "test-report.md", "pr.md"],
}


def open_must_fix(review_text: str) -> int:
    """Count unticked boxes in the '## Must-fix' section of review.md."""
    m = re.search(r"^## Must-fix\s*$(.*?)(?=^## |\Z)", review_text, re.MULTILINE | re.DOTALL)
    if not m:
        return 0
    return len(re.findall(r"^\s*- \[ \]", m.group(1), re.MULTILINE))


def missing_items(root: str, task: str, step: str) -> list[str]:
    folder = os.path.join(root, "docs", "plans", task)
    missing = [f for f in REQUIRED.get(step, []) if not os.path.exists(os.path.join(folder, f))]
    review = os.path.join(folder, "review.md")
    if os.path.exists(review):
        n = open_must_fix(open(review).read())
        if n:
            missing.append(f"review.md still has {n} open must-fix item(s)")
    grill = os.path.join(folder, "grill.md")
    if os.path.exists(grill) and re.search(r"^## Open human questions\s*$\s*^- \[ \]", open(grill).read(), re.MULTILINE):
        missing.append("grill.md still has open human questions")
    return missing


def main() -> int:
    try:
        data = json.load(sys.stdin)
    except Exception:
        data = {}
    root = os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd()
    state_path = os.path.join(root, ".claude", "state", "active-task.json")
    if not os.path.exists(state_path):
        return 0
    with open(state_path) as f:
        state = json.load(f)
    step = state.get("step")
    if step not in REQUIRED:
        return 0
    missing = missing_items(root, state["task"], step)
    if not missing:
        return 0
    if state.get("blocked") or data.get("stop_hook_active"):
        return 0  # blocked once already: let the session stop. Keep the marker: runlog.py end needs its start time.
    state["blocked"] = True
    with open(state_path, "w") as f:
        json.dump(state, f)
    print(
        f"Stop contract (.claude/hooks/stop_contract.py): {COMMAND[step]} {state['task']} is not done. Missing: "
        + "; ".join(missing)
        + ". Finish these, or tell the human why they can't be done.",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    sys.exit(main())
