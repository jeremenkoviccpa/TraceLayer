"""Tests for the harness hooks. Run: python3 -m unittest discover -s .claude/hooks -v"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
GUARD = os.path.join(HERE, "guard.py")
STOP = os.path.join(HERE, "stop_contract.py")


def make_repo(branch: str) -> str:
    repo = tempfile.mkdtemp(prefix="guardrepo")
    run = lambda *a: subprocess.run(a, cwd=repo, capture_output=True, check=True)  # noqa: E731
    run("git", "init", "-q", "-b", branch)
    run("git", "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init")
    return repo


def guard(command: str, repo: str) -> subprocess.CompletedProcess:
    payload = json.dumps({"tool_name": "Bash", "tool_input": {"command": command}, "cwd": repo})
    env = {**os.environ, "CLAUDE_PROJECT_DIR": repo}
    return subprocess.run([sys.executable, GUARD], input=payload, capture_output=True, text=True, env=env)


class GuardTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.main_repo = make_repo("main")
        cls.feature_repo = make_repo("feat/x")

    BLOCKED = [
        ("rm -rf outside the repo", "rm -rf ~/Documents", "main_repo"),
        ("rm -r -f on a system path", "rm -r -f /opt/data", "feature_repo"),
        ("force push to main", "git push --force origin main", "feature_repo"),
        ("force push while on main", "git push -f", "main_repo"),
        ("reset --hard on main", "git reset --hard origin/main", "main_repo"),
        ("DROP TABLE on the dev db", 'psql tracelayer -c "DROP TABLE users"', "feature_repo"),
        ("TRUNCATE on prod url", 'psql "$DATABASE_URL" -c "truncate audit_logs"', "feature_repo"),
        ("cat .env", "cat backend/.env", "feature_repo"),
        ("echo a secret", "echo $SECRET_KEY", "feature_repo"),
        ("printenv everything", "printenv | sort", "feature_repo"),
        ("gh auth token printed", "gh auth token", "feature_repo"),
    ]

    ALLOWED = [
        ("rm -rf inside the repo", "rm -rf frontend/.next", "main_repo"),
        ("rm -rf a temp folder", "rm -rf /tmp/claude-scratch/run1", "feature_repo"),
        ("normal push of a branch", "git push -u origin chore/ai-harness-v2", "feature_repo"),
        ("force push a feature branch", "git push --force-with-lease origin feat/x", "feature_repo"),
        ("reset --hard on a feature branch", "git reset --hard HEAD~1", "feature_repo"),
        ("DROP TABLE on the test db", 'psql tracelayer_test -c "DROP TABLE users"', "feature_repo"),
        ("cat .env.example", "cat .env.example", "feature_repo"),
        ("check a secret is set without printing it", '[ -n "$SECRET_KEY" ] && echo set', "feature_repo"),
        ("token captured, not printed", "GH_TOKEN=$(gh auth token --user me) gh pr list", "feature_repo"),
        ("pytest", "cd backend && pytest tests/ -q", "feature_repo"),
        ("docs that mention a risky command", "echo 'never run gh auth token in a log' >> notes.md", "feature_repo"),
    ]

    def test_blocked(self):
        for name, cmd, repo in self.BLOCKED:
            with self.subTest(name):
                r = guard(cmd, getattr(self, repo))
                self.assertEqual(r.returncode, 2, f"{cmd!r} should be blocked")
                self.assertIn("Blocked by .claude/hooks/guard.py", r.stderr)

    def test_allowed(self):
        for name, cmd, repo in self.ALLOWED:
            with self.subTest(name):
                r = guard(cmd, getattr(self, repo))
                self.assertEqual(r.returncode, 0, f"{cmd!r} should be allowed, got: {r.stderr}")

    def test_non_bash_tools_pass(self):
        payload = json.dumps({"tool_name": "Read", "tool_input": {"file_path": ".env"}})
        r = subprocess.run([sys.executable, GUARD], input=payload, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0)


class StopContractTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="stoprepo")
        self.task = os.path.join(self.root, "docs", "plans", "t1")
        os.makedirs(self.task)
        os.makedirs(os.path.join(self.root, ".claude", "state"))
        with open(os.path.join(self.root, ".claude", "state", "active-task.json"), "w") as f:
            json.dump({"task": "t1", "step": "build"}, f)

    def stop(self, active=False):
        env = {**os.environ, "CLAUDE_PROJECT_DIR": self.root}
        return subprocess.run([sys.executable, STOP], input=json.dumps({"stop_hook_active": active}),
                              capture_output=True, text=True, env=env)

    def write(self, name, text="x"):
        with open(os.path.join(self.task, name), "w") as f:
            f.write(text)

    def test_blocks_once_when_files_missing(self):
        self.write("plan.md")
        first = self.stop()
        self.assertEqual(first.returncode, 2)
        self.assertIn("grill.md", first.stderr)
        self.assertIn("test-report.md", first.stderr)
        self.assertEqual(self.stop().returncode, 0, "second stop must go through")
        self.assertTrue(os.path.exists(os.path.join(self.root, ".claude", "state", "active-task.json")),
                        "the marker must survive: runlog.py end reads the start time from it")

    def test_blocks_on_open_must_fix(self):
        for f in ("ticket.md", "grill.md", "plan.md", "plan-review.md", "test-report.md"):
            self.write(f)
        self.write("review.md", "## Verdict: changes requested\n## Must-fix\n- [x] a\n- [ ] b\n## Nice-to-have\n- [ ] c\n")
        r = self.stop()
        self.assertEqual(r.returncode, 2)
        self.assertIn("1 open must-fix", r.stderr)

    def test_passes_when_done(self):
        for f in ("ticket.md", "grill.md", "plan.md", "plan-review.md", "test-report.md"):
            self.write(f)
        self.write("review.md", "## Must-fix\n- [x] a\n## Nice-to-have\n- [ ] c\n")
        self.assertEqual(self.stop().returncode, 0)

    def test_no_active_task_passes(self):
        os.remove(os.path.join(self.root, ".claude", "state", "active-task.json"))
        self.assertEqual(self.stop().returncode, 0)


if __name__ == "__main__":
    unittest.main()
