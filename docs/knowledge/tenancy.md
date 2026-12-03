# Tenancy

As of 2026-12-03.

- Every customer is a **company**; every customer-data row carries `company_id`. `AGENTS.md` → "What TraceLayer is"
- Every query on customer data filters `company_id == current_user.company_id`. Never take `company_id` from the request
  body or query. `AGENTS.md` → Conventions; pattern in `backend/api/v1/risks.py` (see the `api-endpoint` skill)
- Another company's object returns **404, not 403**, so its existence isn't revealed. `.claude/skills/api-endpoint/SKILL.md` §2
- Foreign ids in a body (owner, vendor, ...) are checked against the same company before saving. `create_risk` in `api/v1/risks.py`
- `current_user.company_id` can be the **client** company during a partner context switch, so scoping by it is correct there too. `core/deps.py:36-41`
- Tests: `test_*_isolated_between_companies` is the pattern for "company A can't see B's rows". `.claude/skills/security-check/SKILL.md` §2
- Tenant and user **UUIDs** are fine in logs; emails, tokens and request bodies are not. `.claude/skills/security-check/SKILL.md` §4
