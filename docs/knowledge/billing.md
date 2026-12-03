# Billing

As of 2026-12-03.

- Plans live on `Company.plan` (`String(20)`, default `"free"`); the paid plan is `"growth"`. `backend/models/company.py:21`
- Paid routes depend on `require_growth`, which returns **402** with an upgrade message unless the company is on Growth.
  Emails in `INTERNAL_ADMINS` bypass the gate. `backend/core/plan_gate.py:12-26`, `backend/core/config.py:51-55`
- Payments are **Paddle**: hosted checkout `POST /v1/billing/checkout`, portal `POST /v1/billing/portal`,
  subscription `GET /v1/billing/subscription`, and a signed webhook `POST /v1/billing/webhook` that rejects a bad
  `Paddle-Signature`. `backend/api/v1/billing.py:23-91`
- Rule (not checked route by route yet): billing actions should use `get_current_admin`. `.claude/skills/security-check/SKILL.md` §3
