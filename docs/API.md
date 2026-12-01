# API

JSON over HTTP. Send `Authorization: Bearer <token>` after signing in. Workspace routes need `?ws=<id>` (`apac-hq`, `americas`, `europe`, `sandbox`).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health` | Public |
| GET | `/api/overview` | Public counts for the intro screen |
| POST | `/api/auth/login` | `{email, password}` returns `{token, user}`. 401 on bad credentials, 429 after five failures |
| GET | `/api/me` | Current user |
| GET | `/api/workspaces` | Workspaces the user may open |
| GET | `/api/jobs` | Open roles |
| GET | `/api/dashboard` | KPIs, insight, 14-day trend, activity log, workforce table |
| GET | `/api/employees`, `/api/employees/:id` | List and profile (burnout, attrition, 14 days) |
| GET | `/api/candidates` | Ranked, without resume text |
| POST | `/api/candidates` | `{name, jobId, resume}`. Admin or manager. 400 invalid, 409 duplicate for the same role |
| GET | `/api/candidates/:id` | Includes resume, match and scorecard |
| POST | `/api/candidates/:id/stage` | `{stage}`. One step forward or `rejected`; `hired` and `rejected` are final (409) |
| GET | `/api/onboarding` | New hires with checklists |
| POST | `/api/onboarding/:id/:task` | Toggle task 0-5. Admin or manager |
| GET | `/api/attendance` | Daily rates, burnout table, today's status |
| POST | `/api/copilot` | `{question}` up to 300 characters |
| GET | `/api/reports/:kind?format=` | `kind`: workforce, recruitment, attrition. `format`: csv, md, html. Admin or manager |

Errors are `{ "error": "message" }` with 400, 401, 403, 404, 409, 413 or 429.
