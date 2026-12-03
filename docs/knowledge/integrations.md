# Integrations

As of 2026-12-03.

- One adapter per tool in `backend/integrations/<tool>/adapter.py` (~130 tools). Each implements `IntegrationAdapter`:
  `connect(credentials)`, `collect_evidence()`, `normalize(raw)`. `backend/integrations/base.py:9-30`
- An adapter raises `IntegrationAuthError` when credentials are rejected. `backend/integrations/base.py:4`
- Credentials are stored Fernet-encrypted in `Integration.credentials_enc`; one integration per type per company
  (`UniqueConstraint("company_id", "integration_type")`). `backend/models/integration.py:17-28`
- Connect/list/disconnect go through `services/integration_service.py` and are scoped by `company_id` (lines 13-62).
  Evidence collection runs in `services/collector_service.py`.
- Never return `credentials_enc` in a response or log it. `AGENTS.md` → Secrets; `.claude/skills/api-endpoint/SKILL.md` §4
- Rule (not checked route by route yet): integration management should use `get_current_admin`. `.claude/skills/security-check/SKILL.md` §3
