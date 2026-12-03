# Knowledge base

The harness memory layer. Short pages that an agent reads **before** it reads code, so each run doesn't have to rebuild
context from scratch. The answerer checks `decisions.md` first, then the domain page, then the code.

| Page | What's in it |
|---|---|
| [decisions.md](decisions.md) | Register of settled questions: question, answer, source, date, task. ADRs and accepted grill answers land here. |
| [auth.md](auth.md) | Login, tokens, 2FA, SSO, partner context switch |
| [tenancy.md](tenancy.md) | How company scoping works and how to test it |
| [integrations.md](integrations.md) | Adapters, credentials, evidence collection |
| [billing.md](billing.md) | Plans, the Growth gate, Paddle |

## Rules
- Every line cites a source (`file:line`, ADR, commit). If the code changed and the page didn't, **the code wins**:
  fix the page in the same PR.
- `/grill` appends accepted answers to `decisions.md` as they happen. A new ADR adds a row too.
- Domain pages change only through `/ship-task`'s **knowledge proposal**, which a human approves. Never silently.
- Keep each page under a screen. Link to code; don't copy it.
