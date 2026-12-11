# TalentHub

Campus placement portal (Node.js REST API) built for **KLE Technological University – AI-Assisted Software Development, Lab 7 (AI-Assisted Security Review)**.

* Includes a simple web UI at http://127.0.0.1:3000/ (added after the Part A-C review; static files in `public/`, rendered with textContent only).
* Zero third-party npm dependencies - uses only Node.js built-ins (`node:http`, `node:sqlite`, `node:crypto`, `node:test`). Requires **Node >= 22.13**.
* **Dummy data only.** Seed accounts (password `Passw0rd!`): `tpo1` (TPO), `rec1` (recruiter), `stud1`, `stud2`, `stud3` (students).

## Run
```bash
npm start            # http://127.0.0.1:3000
npm test             # functional / regression tests
npm run test:security
```

## API
| Method | Path | Notes |
|---|---|---|
| POST | /api/auth/login | `{username, password}` -> `{token, role}` (use `Authorization: Bearer <token>`) |
| GET | /api/me | current session |
| GET | /api/jobs | list jobs |
| POST | /api/jobs | create job |
| GET | /api/students/search?branch=CSE | search students by branch |
| GET | /api/students/:studentId/jobs/:jobId/eligibility | eligibility check |
| POST | /api/offers | TPO issues offer `{studentId, jobId}` |
| GET | /api/offers/mine | student's own offers |
| GET | /api/offers/files/:filename | download offer letter |

## Lab 7 evidence
See `evidence/` (raw test output) and `docs/` (security review report). Git history tells the story:
baseline -> Part A evidence -> Part B corrections -> Part C verification.

## Security review (Lab 7)
* Report: `docs/TalentHub_Lab7_Security_Review.docx`
* Tags: `v1-baseline` (vulnerable) -> `partA-evidence` -> `partB-corrections` -> `partC-verification`
* Reproduce "before": `git checkout partA-evidence && npm run test:security` (13 failures)
* Reproduce "after": `git checkout main && npm run test:security` (13 passes)
* Not run in the build environment (no network): Semgrep, `npm audit`, `npx license-checker --summary` - run them locally and add the output to `evidence/`.
