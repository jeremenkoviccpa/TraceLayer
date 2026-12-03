#!/usr/bin/env python3
"""PreToolUse guard for Bash commands.

Claude Code sends the tool call as JSON on stdin. If the command is one of the risky
patterns below, we exit with code 2 and explain why on stderr: Claude Code then blocks
the call and shows the reason to the model, which has to pick a safer command.

Blocked:
  1. rm -rf on a path outside the repo (temp folders are allowed)
  2. git push --force to main
  3. git reset --hard while on main
  4. DROP TABLE / DROP DATABASE / TRUNCATE unless the command names a test database
  5. commands that print .env files or secrets (cat .env, printenv, echo $SECRET_KEY, ...)

Standard library only. Tests: .claude/hooks/test_guard.py
Turn it off: remove the PreToolUse entry from .claude/settings.json (see docs/harness/README.md).
"""

from __future__ import annotations

import json
import os
import re
import shlex
import subprocess
import sys

TEMP_ROOTS = ("/tmp", "/private/tmp", "/var/folders", "/private/var/folders")
SECRET_WORDS = r"(SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|FERNET|CREDENTIAL)"


def _segments(command: str) -> list[list[str]]:
    """Split a shell line into simple commands (on ; && || | and newlines) and tokenize each."""
    parts = re.split(r"\|\||&&|;|\||\n", command)
    out = []
    for part in parts:
        part = part.strip()
        if not part:
            continue
        try:
            tokens = shlex.split(part)
        except ValueError:
            tokens = part.split()
        # drop leading env assignments and wrappers such as sudo / command / time
        while tokens and (re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", tokens[0]) or tokens[0] in ("sudo", "command", "time", "nohup")):
            tokens = tokens[1:]
        if tokens:
            out.append(tokens)
    return out


def _current_branch(cwd: str) -> str:
    try:
        return subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=cwd, capture_output=True, text=True, timeout=5
        ).stdout.strip()
    except Exception:
        return ""


def _inside(path: str, root: str) -> bool:
    root = os.path.realpath(root)
    return path == root or path.startswith(root.rstrip("/") + "/")


def check_rm(tokens: list[str], cwd: str, repo: str) -> str | None:
    if os.path.basename(tokens[0]) != "rm":
        return None
    flags = "".join(t.lstrip("-") for t in tokens[1:] if t.startswith("-") and not t.startswith("--"))
    long_flags = {t for t in tokens[1:] if t.startswith("--")}
    recursive = "r" in flags or "R" in flags or "--recursive" in long_flags
    force = "f" in flags or "--force" in long_flags
    if not (recursive and force):
        return None
    targets = [t for t in tokens[1:] if not t.startswith("-")]
    for target in targets:
        expanded = os.path.expanduser(os.path.expandvars(target))
        if "$" in expanded or "`" in expanded:
            return f"rm -rf on '{target}': the path uses a variable the guard can't resolve, so it can't prove it is inside the repo."
        resolved = os.path.realpath(os.path.join(cwd, expanded))
        if _inside(resolved, repo) and resolved != os.path.realpath(repo):
            continue
        if any(_inside(resolved, t) and resolved != os.path.realpath(t) for t in TEMP_ROOTS):
            continue
        if resolved == os.path.realpath(repo):
            return "rm -rf on the repo root itself."
        return f"rm -rf on '{target}' resolves to {resolved}, which is outside the repo ({repo})."
    return None


def check_git(tokens: list[str], cwd: str) -> str | None:
    if os.path.basename(tokens[0]) != "git":
        return None
    args = tokens[1:]
    # skip global options such as -C <dir>
    while args and args[0].startswith("-"):
        if args[0] in ("-C", "-c") and len(args) > 1:
            if args[0] == "-C":
                cwd = os.path.join(cwd, args[1])
            args = args[2:]
        else:
            args = args[1:]
    if not args:
        return None
    sub, rest = args[0], args[1:]
    if sub == "push":
        force = any(a in ("-f", "--force", "--force-with-lease") or a.startswith("--force-with-lease=") for a in rest)
        plus_main = any(re.fullmatch(r"\+(\S+:)?(refs/heads/)?main", a) for a in rest)
        if not (force or plus_main):
            return None
        refspecs = [a for a in rest if not a.startswith("-")][1:]  # first positional is the remote
        if plus_main or any(re.fullmatch(r"(\S+:)?(refs/heads/)?main", r) for r in refspecs):
            return "force push to main. Main's history is shared; open a PR or push a new branch instead."
        if not refspecs and _current_branch(cwd) == "main":
            return "force push while on main. Main's history is shared; open a PR or push a new branch instead."
    if sub == "reset" and "--hard" in rest and _current_branch(cwd) == "main":
        return "git reset --hard on main throws away commits and local changes on the shared branch. Make a branch first."
    return None


def check_sql(command: str) -> str | None:
    if not re.search(r"\b(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE)\b", command, re.IGNORECASE):
        return None
    if re.search(r"\w+_test\b|\btest_\w+|TEST_DATABASE_URL", command, re.IGNORECASE):
        return None
    return "DROP/TRUNCATE without a test database named in the command. Only *_test databases may be dropped or truncated by an agent."


def check_secrets(command: str, segments: list[list[str]]) -> str | None:
    readers = {"cat", "less", "more", "head", "tail", "bat", "grep", "rg", "awk", "sed", "strings", "xxd", "od", "nl", "tac", "type"}
    for tokens in segments:
        name = os.path.basename(tokens[0])
        files = [t for t in tokens[1:] if not t.startswith("-")]
        if name in readers and any(re.search(r"(^|/)\.env(\.(?!example\b)[\w.-]+)?$", f) for f in files):
            return "this prints a .env file. Its values are secrets; read .env.example or core/config.py for the names instead."
        if (name == "printenv" and len(tokens) == 1) or (name == "env" and len(tokens) == 1) or (name in ("set", "export") and len(tokens) == 1):
            return "this prints every environment variable, which includes secrets. Check one non-secret variable by name instead."
        if name == "printenv" and len(tokens) > 1 and re.search(SECRET_WORDS, tokens[1], re.IGNORECASE):
            return f"this prints the secret variable {tokens[1]}."
        if name in ("echo", "printf") and re.search(r"\$\{?[A-Za-z_]*" + SECRET_WORDS, " ".join(tokens[1:]), re.IGNORECASE):
            return "this echoes a secret variable. To check it is set, use: [ -n \"$VAR\" ] && echo set"
    # gh auth token prints a live token unless it is captured into a variable
    # (only in command position, so text that merely mentions it, e.g. in docs, passes)
    if re.search(r"(?:^|[;&|\n]|(?<!\$)\()\s*gh\s+auth\s+token", command):
        return "gh auth token prints a live GitHub token."
    return None


def check(command: str, cwd: str, repo: str) -> str | None:
    segments = _segments(command)
    for tokens in segments:
        for fn in (lambda t: check_rm(t, cwd, repo), lambda t: check_git(t, cwd)):
            reason = fn(tokens)
            if reason:
                return reason
    return check_sql(command) or check_secrets(command, segments)


def main() -> int:
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0  # never break the session on bad input
    if data.get("tool_name") != "Bash":
        return 0
    command = (data.get("tool_input") or {}).get("command", "")
    cwd = data.get("cwd") or os.getcwd()
    repo = os.environ.get("CLAUDE_PROJECT_DIR") or cwd
    reason = check(command, cwd, repo)
    if reason:
        print(f"Blocked by .claude/hooks/guard.py: {reason}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
