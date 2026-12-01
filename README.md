# IntellectHR

A working **prototype** of an AI HR suite: sign in, pick a workspace, and use a workforce dashboard, candidate ranking with scorecards, onboarding checklists, attendance and burnout signals, a rule-based copilot and downloadable reports. Everything runs on generated sample data.

![Dashboard](docs/screenshots/4-dashboard.png)

## What this is, and what it is not

This is the first slice of a larger idea, built to be honest about its scope.

| Planned in the full product | In this prototype |
| --- | --- |
| Interview recording, Whisper transcription, GPT-4o scorecards | **Not built.** Candidate scorecards are deterministic keyword scoring over resume text. |
| ML attrition and burnout models | **Not built.** Burnout and attrition are transparent rules (the factors are shown for each person). |
| Branded PDF and PowerPoint reports with AI narrative | **Not built.** Reports download as CSV, Markdown or print-ready HTML. |
| SSO, MFA, enterprise security | **Not built.** Demo accounts with hashed passwords, signed expiring tokens, three roles and per-workspace access. |
| Multi-tenant database, HRMS integrations | **Not built.** Generated sample data plus a small JSON state file. |

No language model is called anywhere. Numbers on screen come from code you can read in `src/domain/`.

## Run it

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

Node 20 or newer. No runtime dependencies. Set `PORT`, `HOST`, `DATA_DIR` and `SESSION_SECRET` to change the defaults.

### Demo accounts

All three use the password `demo-password`. These are published on purpose; there is no real user database.

| Email | Role | Workspaces | Can |
| --- | --- | --- | --- |
| m.pillai@meridian.example | HR admin | all four | everything |
| r.nair@meridian.example | Manager | APAC HQ, Sandbox | everything except other workspaces |
| v.iyer@meridian.example | Viewer | Sandbox | read, use the copilot; no edits, no exports |

Five failed sign-ins lock an email for 15 minutes.

## Features

- **Dashboard.** Active candidates, average match score, attendance with day-over-day change, burnout alerts, a 14-day focus trend, an activity log, and a workforce table. Click a person to open their profile.
- **Recruitment.** Candidates ranked by match against the role. Add a candidate by pasting resume text; the parser finds skills and stated years of experience. Each scorecard shows technical, communication, collaboration and overall scores, the evidence behind them, a Hire / Consider / No hire suggestion and a reminder that a person decides. Move candidates one stage at a time (applied, screening, interview, offer, hired) or reject. Names and personal attributes never enter the score.
- **Onboarding.** New hires from the last 60 days plus anyone marked hired, with a six-task checklist.
- **Attendance and workload.** Daily attendance rate and a burnout table. Employees who have not consented to activity analysis are excluded and shown as such.
- **Copilot.** Ask in plain words about burnout, attrition, absences, top candidates or headcount. Answers come from fixed rules over the data.
- **Reports.** Workforce, recruitment and attrition reports as CSV (formula-injection safe), Markdown or HTML.

## How the scores work

- **Match** = 70% required-skill coverage, 10% nice-to-have coverage, 20% experience against the role minimum.
- **Burnout** (last 10 working days) = `(avg hours - 8) x 18 + late-night days x 7 + days over 9 h x 4 - leave days x 3`, clamped to 0-100. High at 60, medium at 35.
- **Attrition** adds points for under a year of tenure, a rating of 3 or below, two or more unplanned absences, and burnout level. The reasons are listed with the score.

These are triage signals for a conversation, not decisions about a person.

## Security notes

Passwords are hashed with scrypt and compared in constant time; unknown emails take the same time as wrong passwords. Tokens are HMAC-signed and expire after 8 hours. Every route except health, overview and login needs a token, and workspace access is checked on every call. Request bodies are capped at 64 KB (oversize bodies get a 413). The page is served with a strict Content-Security-Policy, all output is escaped, and CSV cells that start with `=`, `+`, `-` or `@` are neutralised. This is still a demo: do not put real personal data into it.

## Develop

```bash
npm run typecheck
npm test            # 27 tests: domain rules, API, auth, RBAC, persistence
npm run build
```

API reference: [docs/API.md](docs/API.md). CI runs typecheck, tests, build and a smoke test of the built server on Linux and Windows with Node 20 and 22.

## License

MIT
