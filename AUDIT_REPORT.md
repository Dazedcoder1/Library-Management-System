# Shelfwise baseline audit

Phase 0 of the Shelfwise transformation plan, together with Phase 3.0 (the librarian workspace audit).
Written on 16 December 2026 against `main` at `d95cd3f` (the crimson palette and motion release).

This report changes no code. It records what exists today, what the tests prove, the risks found,
and how the current app compares with the transformation plan, so that every later phase can be
checked against it for regressions.

---

## 1. Summary

- Shelfwise is a working library system with a real backend: a TypeScript Hono API running as a
  Neon Function on Neon Postgres, object storage for covers and book files, and a React 19 site on
  GitHub Pages. A separate demo build runs the same site against an in-browser stand-in server.
- The baseline is green: 62 server tests (run twice, on in-memory Postgres and on real Postgres 17)
  and 84 frontend tests pass, and both builds and the server typecheck pass.
- Circulation, holds and fines are already transactional, with row locks on the member, copy, loan,
  hold and fine rows they change. Money is stored as `numeric(10, 2)` and calculated in whole cents.
- The biggest gaps against the plan are structural, not cosmetic:
  1. Only three roles exist (Admin, Librarian, Member). The plan asks for five with granular permissions.
  2. There is no rate limiting on sign-in, registration or setup.
  3. The activity log is free text. It has no entity ids, so it can't back a transaction history,
     "librarian responsible", receipts or a proper audit trail.
  4. Fines are paid in full only. There is no payments table, receipt number, payment method or
     partial payment.
  5. Copies have a status but no condition (new, good, fair), branch or rack.
  6. Renewals are a counter on the loan, with no history.
- None of these are bugs in today's features. They are the schema and permission work that Phase 3
  needs first, and each can be done with additive migrations (no destructive changes).

---

## 2. Baseline test results

Recorded from CI run 49788141645 on `d95cd3f`.

| Suite | Result |
|---|---|
| Server typecheck | Pass |
| Server tests, in-memory Postgres (pglite) | 9 files, 62 tests, all pass |
| Server tests, real Postgres 17 | 9 files, 62 tests, all pass |
| Server build | Pass |
| Frontend tests (Vitest, jsdom) | 17 files, 84 tests, all pass |
| Frontend production build | Pass |
| `npm audit` server | 0 vulnerabilities |
| `npm audit --omit=dev` frontend | 0 vulnerabilities |
| `npm audit` frontend, dev tools included | 3 (1 moderate, 2 critical), all in Vitest 3.2's test runner (`@vitest/mocker`, `tinypool`). Fixed by moving the frontend to Vitest 5, which the server already uses. Not shipped to users. |

CI warnings worth clearing later: Node's `url.parse` deprecation (DEP0169) and esbuild's install
script not being listed in `allowScripts`.

Server test files: `auth`, `catalogue`, `circulation`, `contract`, `extras`, `files`,
`illustrations`, `librarian`, `reading-admin`.

Frontend test files: `App`, `api/client`, `BookCover`, `BookFiles`, `Guards`, `demo/decodeText`,
`demo/server`, `i18n/index`, `i18n/translate`, `lib/badges`, `lib/book`, `lib/code128`,
`lib/format`, `lib/highlights`, `lib/speech`, `CataloguePage`, `SetupPage`.

There are no end-to-end (browser) tests yet. The plan asks for 15 end-to-end scenarios.

---

## 3. Architecture

```
GitHub Pages (React 19 + Vite 7 + Tailwind 4 + TanStack Query 5)
   │   real build: VITE_API_URL = the Neon Function address
   │   demo build: VITE_DEMO = true, in-browser stand-in server (frontend/src/demo/server.ts)
   ▼
Neon Function "api" (Hono, TypeScript)   ── server/functions/api.ts, server/neon.ts
   ├── Neon Postgres (pg), migrations in server/src/migrations.ts (schema_migrations table)
   ├── Object storage (S3-compatible: AWS, R2, MinIO), else a local folder
   ├── Project Gutenberg (catalogue records, book texts, illustrations)
   └── Schedule: POST /jobs/housekeeping every 15 minutes
```

| Layer | Main files |
|---|---|
| Server entry | `server/src/app.ts`, `context.ts`, `http.ts`, `errors.ts`, `startup.ts` |
| Auth | `jwt.ts` (HS256, 12-hour tokens), `accounts.ts` (bcrypt cost 10, card numbers) |
| Data | `db.ts`, `migrations.ts`, `model.ts`, `books.ts`, `validate.ts`, `time.ts` |
| Files | `storage.ts`, `routes/files.ts` |
| Free books | `gutenberg.ts`, `texts.ts`, `illustrations.ts` |
| Jobs | `jobs.ts` (due-soon and overdue notices, hold expiry, text downloads) |
| Routes | `routes/auth, users, books, circulation, reading, admin, files, misc, highlights, challenges, librarian` |
| Site | `frontend/src/App.tsx` (routes), `components/Layout.tsx`, `components/nav.ts`, `pages/*`, `api/client.ts`, `api/endpoints.ts`, `api/types.ts` |
| Workflows | `.github/workflows/ci.yml`, `pages.yml` (Website), `catalog.yml` (catalogue refresh) |

Size: about 24,000 lines of code, plus a 10,000-book demo catalogue file.

### Demo and production are separate builds

- `DEMO` is `import.meta.env.VITE_DEMO === 'true'`, fixed at build time. Only a demo build calls the
  stand-in server; a real build only ever calls `VITE_API_URL`. A real build can't fall back to demo
  data, which is what the plan asks for.
- The Website workflow builds the real app when the repository variable `API_URL` is set, and the
  demo otherwise. Today `API_URL` isn't set, so the public site is the demo.
- The real server starts with no accounts and no sample data. The first visitor creates the admin
  account on the setup page, guarded by an advisory lock so two people can't both become admin.

---

## 4. Routes and features

### Site pages (`frontend/src/App.tsx`)

| Path | Who | Page |
|---|---|---|
| `/` | Everyone | Landing page (visitors) or home |
| `/setup`, `/login`, `/register` | Everyone | First-run setup, sign in, sign up |
| `/discover`, `/catalogue`, `/paid`, `/books/:id` | Everyone | Discover, browse, paid books, book page |
| `/books/:id/read` | Everyone | Reader (typeset pages, fonts, listen mode, highlights) |
| `/ask` | Everyone (when switched on) | AI librarian (keyword answers until an API key and the SDK are added) |
| `/shelf`, `/goals`, `/account`, `/notifications` | Signed in | My shelf, goals and badges, account, notifications |
| `/dashboard`, `/circulation`, `/holds`, `/fines`, `/members`, `/members/:id`, `/books/new`, `/books/:id/edit` | Staff | Librarian workspace |
| `/admin`, `/settings` | Admin | Admin portal, library settings |

### API (92 routes)

| Area | Routes |
|---|---|
| Auth | `POST /api/auth/register`, `GET/POST /api/auth/setup`, `POST /api/auth/login`, `GET/PUT /api/auth/me`, `POST /api/auth/me/password` |
| Members | `GET/POST /api/users`, `GET/PUT/DELETE /api/users/:id`, `GET /api/users/by-card/:card` |
| Catalogue | `GET/POST /api/books`, `GET/PUT/DELETE /api/books/:id`, `/similar`, `/text`, `/reviews`, `/favorite`, `/cover`, `/file`, `/copies`, `GET /api/books/genres`, `GET /api/books/export`, `POST /api/books/import` |
| Copies | `PATCH/DELETE /api/copies/:id` |
| Circulation | `GET /api/loans`, `POST /api/loans/checkout`, `POST /api/loans/return`, `POST /api/loans/:id/return`, `/renew`, `/lost` |
| Holds | `GET/POST /api/holds`, `DELETE /api/holds/:id`, `POST /api/holds/:id/checkout` |
| Fines | `GET/POST /api/fines`, `POST /api/fines/:id/pay`, `POST /api/fines/:id/waive` |
| Member self-service | `/api/me/summary, loans, holds, fines, favorites, reading, stats, goal, highlights` |
| Community | `/api/challenges`, `/api/books/:id/reviews`, `DELETE /api/reviews/:id` |
| Staff | `GET /api/dashboard`, `GET/POST /api/librarian` |
| Admin | `/api/admin/overview, activity, activity/actions, reviews, users/:id/password, books/bulk, texts, gutenberg, storage`, `GET/PUT /api/settings` |
| Files | `GET /api/files/covers/:name`, `GET /api/files/download` (signed links) |
| Other | `GET /api/notifications` and read actions, `GET /api/health`, `POST /jobs/housekeeping` |

---

## 5. Database

Migrations are append-only and versioned in `schema_migrations`. All changes so far are additive
(new tables and columns), which is the pattern later phases should keep.

| Table | Purpose and notes |
|---|---|
| `users` | email (unique), bcrypt hash, name, phone, role (`ADMIN`, `LIBRARIAN`, `MEMBER`), card number (unique), status (`ACTIVE`, `SUSPENDED`), reading goal |
| `books` | catalogue record: ISBN, title, subtitle, authors, publisher, year, genre, language, pages, description, cover, tags, read URL, cover/file keys, price and shop link, loan count, ratings. ISBN has an index but is **not unique**. No edition or subjects columns. |
| `copies` | one row per physical copy: barcode (unique), status (`AVAILABLE`, `ON_LOAN`, `ON_HOLD_SHELF`, `DAMAGED`, `LOST`, `WITHDRAWN`), shelf location, acquired date. **No condition, branch or rack.** |
| `loans` | copy, member, checkout, due and return times, renewal count, status (`ACTIVE`, `RETURNED`, `LOST`), notice flags. **No record of the staff member who issued or returned it.** |
| `holds` | book, member, reserved copy, status, placed/ready/expiry times. Queue order is the hold id. |
| `fines` | member, loan, amount `numeric(10,2)`, reason (`OVERDUE`, `LOST`, `DAMAGE`, `OTHER`), status (`UNPAID`, `PAID`, `WAIVED`), note. **No payments table, partial payments, method or receipt number.** |
| `activities` | actor id, actor name, action, free-text details, time. **No entity type or id.** |
| `library_settings` | one row: name, currency (INR), loan and renewal days, max renewals (2), max active loans (5), fine per day, fine cap per loan, lost-item fee, pickup days, fine block threshold, announcement, sign-up and reader switches |
| Others | `reviews`, `notifications`, `book_texts`, `reading_progress`, `favorites`, `app_secrets`, `text_jobs`, `free_books_offered`, `highlights`, `reading_days`, `challenges`, `challenge_members` |

---

## 6. Authentication and authorization

How it works today:

- Sign-in returns a signed HS256 token (12 hours by default). The algorithm is pinned and the
  signature is compared in constant time. The signing secret comes from `JWT_SECRET` or
  `APP_JWT_SECRET`, otherwise one is generated and kept in the database.
- On every request the server reloads the user from the database by the token's subject, so a role
  change or suspension takes effect on the next request, not when the token expires.
- Guards in `server/src/http.ts`: `signedIn`, `activeUser`, `staff` (Admin or Librarian), `admin`.
  Every route that changes data calls one of them; member routes check ownership
  (for example renewing or cancelling a hold returns "not found" for someone else's record).
- Staff rules: only an admin can create or edit staff accounts, change roles, delete accounts,
  reset passwords, run bulk book actions, see the admin overview and activity log, and change
  settings. An admin can't change their own role or suspend themselves, and the last admin can't be
  demoted.
- The site stores the token in `localStorage`.

Gaps against the plan's permission model:

- Three roles, not five (Super Administrator, Library Administrator, Head Librarian, Librarian,
  Member), and no per-permission checks. For example any librarian can waive any fine or add a
  manual charge today; the plan wants waivers limited to authorized staff.
- Tokens can't be revoked before they expire (no token id or deny list), so signing out only
  clears the browser copy.

---

## 7. Security review

Ranked by risk. Nothing here is being exploited that we know of; these are hardening items.

| # | Finding | Risk | Suggested fix |
|---|---|---|---|
| 1 | No rate limiting on `/api/auth/login`, `/register`, `/setup`, or the password change. Password guessing is limited only by bcrypt's cost. | High | Per-IP and per-account limits stored in Postgres (a Neon Function has no shared memory), with a short lockout after repeated failures. |
| 2 | The token lives in `localStorage`, so any script injection would expose it, and it can't be revoked. The one raw-HTML spot is the reader, which builds book pages from escaped text (`lib/book.ts`). | Medium | Keep that escaping covered by tests, add a Content-Security-Policy meta tag on the site, add a token id with server-side revocation on sign-out and password change. |
| 3 | `POST /jobs/housekeeping` needs no secret. It is idempotent, but anyone can make the server do the work on demand. | Medium | Require a shared secret header set in the Neon schedule. |
| 4 | Waivers and manual charges are open to every librarian. | Medium | Comes with the permission model in Phase 3. |
| 5 | The activity log is free text with no entity ids, so audits can't link an action to the record it changed. | Medium | Add `entity_type`, `entity_id` and a structured `changes` column (additive migration). |
| 6 | ISBN isn't unique in the database. The CSV import skips duplicates in code; single-book create should be checked. | Low | Partial unique index on normalized ISBN after a duplicate check, or keep the code check and add a test. |
| 7 | The CSV export guards against formula injection for `= + - @` but not a leading tab or carriage return. | Low | Add `\t` and `\r` to the guard. |
| 8 | The token's issuer and issue time aren't checked. | Low | Add `iss` and check it. |
| 9 | `/api/health` doesn't check the database. | Low | Add a cheap `select 1` with a timeout. |
| 10 | Password rule is length 8 only, no breached-password check. | Low | Keep 8 as the minimum, add a common-password list. |
| 11 | Dev-only Vitest advisories in the frontend. | Low | Move the frontend to Vitest 5. |

What is already in good shape:

- All SQL uses parameters. The two places that build SQL text (`status` filters) only insert values
  from fixed lists.
- CORS is an allow-list (`CORS_ORIGINS`, default the Pages site and localhost).
- Internal errors return a generic 500; database integrity errors map to 409.
- Uploads check size (5 MB covers, 50 MB books), extension and file signature, and stored names are
  sanitized. Downloads use 15-minute links.
- Circulation, holds and fines run in transactions with `select ... for update` on the rows they
  change, so two desks can't lend the same copy or pay the same fine twice.
- No server credentials are in frontend variables. The site only receives `VITE_API_URL` and
  `VITE_DEMO`.
- The AI librarian stays off unless the owner adds their own key, and the app does not depend on it.

---

## 8. Deployment

- **Server:** `neon deploy` in `server/` deploys the `api` function, Postgres and the 15-minute
  schedule from `server/neon.ts`. Settings: `DATABASE_URL`, optional `JWT_SECRET`, `CORS_ORIGINS`,
  `S3_*` for storage, `TZ` (default Asia/Kolkata), `ANTHROPIC_API_KEY` (optional).
- **Site:** the Website workflow builds on each push to `main` and publishes to the `gh-pages`
  branch. With `API_URL` set it builds the real app; otherwise the demo, downloading up to 800 MB of
  book texts cached between runs.
- **Catalogue:** the "Refresh book catalogue" workflow rebuilds the 10,000-book demo list on demand.
- Not yet set up: the real server (the owner's Neon deploy and the `API_URL` variable).

---

## 9. Phase 3.0: the librarian workspace today

### What exists

| Area | Today |
|---|---|
| Navigation | Staff see a sidebar: Dashboard, Browse, Ask a librarian, Circulation, Holds, Members, Fines, My account, Notifications, and for admins Admin portal and Settings. A command palette (Ctrl/Cmd+K) searches pages and books. |
| Dashboard (`/dashboard`, `GET /api/dashboard`) | Titles, copies (excluding lost and withdrawn), available copies, members, active loans, overdue loans, due today, holds waiting, holds ready, unpaid fines total; 90-day most borrowed; genre counts; recent activity. |
| Circulation (`/circulation`) | Check out by member (search or card number) and copy barcode, return by barcode, renew, mark lost; camera barcode scanning on phones (`ScanButton`); loan list with Active, Overdue, Returned, Lost, All filters and search. |
| Lending rules (server) | Member must be active and under the fine block threshold; at most `max_active_loans`; copy must be available, or on the hold shelf for this member; a member's own hold is fulfilled at checkout; due date from `loan_days`. |
| Returns (server) | Ends the loan, adds an overdue fine capped per loan, notifies the member, passes the copy to the next hold or back to the shelf, reports who the hold is now ready for. |
| Renewals (server) | Not when overdue, not past `max_renewals`, not when someone is waiting; extends by `renewal_days`. Members can renew their own loans. |
| Holds (`/holds`) | Queue by hold id, ready-for-pickup with an expiry from `hold_pickup_days`, cancel, check out a ready hold, expiry handled by the housekeeping job. |
| Fines (`/fines`) | List and filter, add a manual charge, mark paid, waive with a note. |
| Members (`/members`, `/members/:id`) | Search by name, email or card; filter by role and status; add, edit, suspend, reactivate; member page with loans, holds, fines. Members print their own library card (Code 128) from My account. |
| Inventory | Book editor with ISBN lookup (Open Library, from the browser), cover and file upload, copies with barcode, status and shelf location; CSV import and export; admin bulk delete, genre change and add copy; add any Gutenberg book by number. |
| Notifications | Due soon, overdue, hold ready, fines, with read and mark-all-read. |
| Tests | `circulation.test.ts`, `librarian.test.ts`, `catalogue.test.ts` and `contract.test.ts` cover checkout, returns, renewals, holds, fines, copies and imports. |

### Comparison with the Phase 3 plan

| Plan section | Status | Main work |
|---|---|---|
| 1. Navigation and design | Partial | New staff layout with the ten sections, collapsible sidebar, breadcrumbs, profile menu. Palette to confirm (see section 11). |
| 2. Dashboard and analytics | Partial | Add issued vs available split, date ranges, daily checkouts and returns, monthly trend, overdue trend, most active members, reservation demand. All from existing tables. |
| 3. Circulation desk | Partial | Confirmation summary before issue and return, damaged returns, transaction history with "librarian responsible" (needs a staff column on loans), printable receipt. |
| 4. Scanning | Partial | Scanner dialog for desktop, USB and keyboard scanners, camera choice, torch, duplicate-scan guard. Camera scanning exists today. |
| 5. Inventory | Partial | Copy condition, branch and rack (migration), inventory counts by state, location filters, copy borrowing history, validate-whole-file-first import (today's import is row by row in one transaction and reports skipped rows). |
| 6. ISBN metadata | Partial | Move the lookup to the server with ISBN-10/13 validation, a preview, a duplicate check and no silent overwrite. |
| 7. Members | Partial | Directory columns (overdue, outstanding fines), borrowing history and renewal history, eligibility panel. |
| 8. Reservations | Partial | Reservation dashboard and statuses, queue positions, collection deadline notices, audited queue exceptions. |
| 9. Fines and payments | Partial | Payments table, partial payments if wanted, receipt numbers, payment method, printable receipt, waiver permission. |
| 10. Reports | Missing | Circulation, inventory, member and financial reports with CSV export. |
| 11. Staff notifications | Missing | Notifications today are for members; staff alerts (inventory problems, expiring holds, payments) are new. |
| 12. Staff settings | Missing | Table density, default views, dashboard range (saved per user). |
| 13. Security | Partial | See section 7. |
| 14. Performance | Mostly in place | Server-side paging and search exist; add indexes for new filters and analytics. |
| 15. Tests | Partial | Add the plan's workflow tests as each part lands, and browser end-to-end tests. |

### Schema changes Phase 3 will need

All additive, each with a migration and tests:

1. `copies`: `condition` (NEW, GOOD, FAIR, DAMAGED, LOST), `branch`, `rack`.
2. `loans`: `issued_by`, `returned_by` (staff user ids), plus a `loan_renewals` table.
3. `payments`: fine, amount, method, receipt number, staff member, time; fines keep their status.
4. `activities`: `entity_type`, `entity_id`, structured changes.
5. Roles and permissions tables, or a role list with a fixed permission map in code.
6. Per-user staff preferences.

---

## 10. Regression checklist

Run before merging any later phase. Every item works today.

**Visitors and members**
- [ ] Landing page, Discover, Browse with search and filters, Paid books, book page
- [ ] Sign up (when allowed), sign in, sign out, first-run setup on an empty library
- [ ] Reader: page turns, two-page spread, 11 fonts, sizes, page colours, illustrations, listen mode, highlights and notes, quote pictures
- [ ] My shelf, reading progress, favorites, goals and badges, challenges, reviews
- [ ] Place and cancel a hold, renew own loan, see own fines and notifications
- [ ] Install as an app and read offline; Hindi and Bengali site text
- [ ] Ask a librarian page (keyword mode)

**Staff**
- [ ] Dashboard figures
- [ ] Check out by card number and barcode; scan by camera
- [ ] Return by barcode; overdue fine added; hold passed to the next member
- [ ] Renew; mark lost (lost fee added)
- [ ] Holds: ready list, checkout from hold, cancel, expiry
- [ ] Fines: add, pay, waive
- [ ] Members: search, add, edit, suspend, reactivate, print card
- [ ] Books: add with ISBN lookup, edit, cover and file upload, copies, delete; CSV import and export

**Admin**
- [ ] Admin overview, activity log, reviews moderation, password reset, staff accounts and roles
- [ ] Bulk book actions, book text downloads, add a Gutenberg book, storage status
- [ ] Settings: lending rules, fines, sign-ups, reader switch, announcement

**Builds**
- [ ] Server typecheck, tests on pglite and Postgres, build
- [ ] Frontend tests and build; demo build; Website workflow publishes

---

## 11. Decisions needed before Phase 3.1

1. **Palette.** The site was moved to a crimson and warm-charcoal palette today (PR #18). The plan
   asks for midnight navy, warm ivory and muted gold. Phase 3.1 builds the staff layout, so the
   palette should be settled first.
2. **Order.** The master plan lists Phases 1 and 2 (design system, member experience) before the
   librarian workspace. The Phase 3 brief says to begin with Phase 3.0. This report covers both
   Phase 0 and Phase 3.0, and the plan from here follows Phase 3's own sequence (3.1 to 3.10),
   one reviewable pull request per step.
3. **Phases 4 onward** of the master plan weren't included in the text received, so they aren't
   covered here.
