#!/usr/bin/env python3
"""Run log for the harness: one JSON line per command step in docs/harness/runs.jsonl.

  runlog.py start   --task ID --step STEP [--agent NAME]
  runlog.py end     --task ID --step STEP [--agent NAME] [--asked N] [--auto-answered N] [--to-human N]
                    [--avg-score X] [--review-rounds N] [--must-fix reviewer=N ...] [--both N]
                    [--tests-run N] [--tests-passed N] [--tokens N] [--cost-usd X] [--note TEXT] [--start ISO]
  runlog.py summary --task ID        # markdown table for pr.md

`start` also writes .claude/state/active-task.json, which the Stop contract hook reads.
Tokens and cost stay null unless Claude Code reported them. Never estimate them.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone

ROOT = os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
LOG = os.path.join(ROOT, "docs", "harness", "runs.jsonl")
STATE = os.path.join(ROOT, ".claude", "state", "active-task.json")


def now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _int(v):
    return None if v is None else int(v)


def cmd_start(a) -> None:
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    with open(STATE, "w") as f:
        json.dump({"task": a.task, "step": a.step, "agent": a.agent, "start": now()}, f)
    print(f"run log: started {a.task}/{a.step}")


def cmd_end(a) -> None:
    start = None
    if os.path.exists(STATE):
        with open(STATE) as f:
            state = json.load(f)
        if state.get("task") == a.task and state.get("step") == a.step:
            start = state.get("start")
            state["ended"] = now()
            with open(STATE, "w") as f:
                json.dump(state, f)
    must_fix = {}
    for item in a.must_fix or []:
        name, _, n = item.partition("=")
        must_fix[name] = int(n)
    if a.start:  # explicit start wins, e.g. when another task's start replaced the marker
        start = a.start
    row = {
        "task": a.task,
        "step": a.step,
        "agent": a.agent,
        "start": start,
        "end": now(),
        "questions_asked": _int(a.asked),
        "auto_answered": _int(a.auto_answered),
        "sent_to_human": _int(a.to_human),
        "avg_auto_score": a.avg_score,
        "review_rounds": _int(a.review_rounds),
        "must_fix": must_fix or None,
        "must_fix_both": _int(a.both),
        "tests_run": _int(a.tests_run),
        "tests_passed": _int(a.tests_passed),
        "tokens": _int(a.tokens),
        "cost_usd": a.cost_usd,
        "note": a.note,
    }
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, "a") as f:
        f.write(json.dumps(row) + "\n")
    print(f"run log: {a.task}/{a.step} appended to docs/harness/runs.jsonl")


def _minutes(start, end):
    if not start or not end:
        return "n/a"
    d = datetime.fromisoformat(end) - datetime.fromisoformat(start)
    return f"{d.total_seconds() / 60:.0f} min"


def _fmt(v):
    if v is None:
        return "–"
    if isinstance(v, dict):
        return ", ".join(f"{k} {n}" for k, n in v.items())
    return str(v)


def cmd_summary(a) -> None:
    rows = []
    if os.path.exists(LOG):
        with open(LOG) as f:
            rows = [json.loads(line) for line in f if line.strip()]
    rows = [r for r in rows if r.get("task") == a.task]
    print("| Step | Agent | Time | Questions (auto / human) | Review rounds | Must-fix | Tests (passed / run) | Tokens | Cost |")
    print("|---|---|---|---|---|---|---|---|---|")
    for r in rows:
        q = "–" if r.get("questions_asked") is None else f"{r['questions_asked']} ({_fmt(r.get('auto_answered'))} / {_fmt(r.get('sent_to_human'))})"
        mf = _fmt(r.get("must_fix"))
        if r.get("must_fix_both"):
            mf += f"; both {r['must_fix_both']}"
        t = "–" if r.get("tests_run") is None else f"{_fmt(r.get('tests_passed'))} / {r['tests_run']}"
        print(f"| {r['step']} | {_fmt(r.get('agent'))} | {_minutes(r.get('start'), r.get('end'))} | {q} | "
              f"{_fmt(r.get('review_rounds'))} | {mf} | {t} | {_fmt(r.get('tokens'))} | {_fmt(r.get('cost_usd'))} |")


def main() -> int:
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("start", "end", "summary"):
        s = sub.add_parser(name)
        s.add_argument("--task", required=True)
        if name != "summary":
            s.add_argument("--step", required=True)
            s.add_argument("--agent")
    e = sub.choices["end"]
    for flag in ("--asked", "--auto-answered", "--to-human", "--review-rounds", "--both", "--tests-run", "--tests-passed", "--tokens"):
        e.add_argument(flag)
    e.add_argument("--avg-score", type=float)
    e.add_argument("--cost-usd", type=float)
    e.add_argument("--must-fix", nargs="*", help="reviewer=count")
    e.add_argument("--note")
    e.add_argument("--start", help="ISO time; use when the marker was replaced by another task's start")
    a = p.parse_args()
    {"start": cmd_start, "end": cmd_end, "summary": cmd_summary}[a.cmd](a)
    return 0


if __name__ == "__main__":
    sys.exit(main())
