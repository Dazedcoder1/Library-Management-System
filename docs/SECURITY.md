# Security review

Section 13 of the Phase 3 librarian brief asked for a dedicated security review of the librarian workspace. This page
records what was checked, what protects each area, what changed in the review, and what is left as a known limit.

## What changed in this review

- **Rate limits.** Ten wrong passwords for one email within 15 minutes, or fifty from one network address, make the
  server refuse sign-in for that email or address with `429` until the window passes. A successful sign-in clears that
  email's count. More than twenty new accounts from one network address within an hour are refused the same way.
  Counts live in the `rate_limit_events` table (additive migration 16), so they hold across server copies, and the
  scheduled job deletes rows older than a day.
- **Response headers.** Every API answer now carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and
  `Referrer-Policy: no-referrer`. Answers that don't set their own caching get `Cache-Control: no-store`, so personal
  data isn't kept in shared caches. Book files and covers keep their long-lived caching.
- **Spreadsheet exports.** The catalogue and copies exports already guarded cells starting with `=`, `+`, `-` or `@`.
  They now also guard a leading tab or carriage return, the same as the reports.
- **Tests that pin the rules down** (`server/test/security.test.ts`). The headers, both rate limits, a forged token,
  and a member trying to open, renew, return, pay, cancel or read another member's loans, fines, payments, holds,
  account, activity and reports.

## What was checked

| Area | How it is protected | Where |
|---|---|---|
| Roles | Every staff route calls `staff()` or `admin()` before touching data. Members get 403. | `server/src/http.ts` and each route |
| Object-level access | Loans, payments, holds, highlights and reviews check the owner unless the caller is staff, and answer 404 so a member can't tell what exists. | `routes/circulation.ts`, `fines.ts`, `highlights.ts`, `books.ts` |
| Member privacy | Reports and staff alerts name members by library card only. Receipts show the card, not contact details. Password hashes never leave the server. | `routes/reports.ts`, `model.ts` |
| Passwords | bcrypt with cost 10. Sign-in gives the same message for a wrong email or a wrong password. | `accounts.ts`, `routes/auth.ts` |
| Tokens | Signed with HMAC and checked on every request, including expiry. The user is loaded fresh each time, so a deleted account stops working at once. | `jwt.ts`, `app.ts` |
| Uploads | Staff only. Size limits (5 MB covers, 50 MB book files), an allow-list of types, and a check that the bytes match the type. | `routes/files.ts` |
| Downloads | Served with the stored type and `nosniff`, so a file can't be run as a page. | `routes/files.ts` |
| Input | Every body goes through `Check`, which refuses unknown values for fixed choices and gives field messages. Dates, ids and money are parsed strictly. | `validate.ts` |
| SQL injection | All values go in as query parameters. Column names for sorting come from fixed lists, never from the request. | every route |
| XSS | React escapes text. The one place that sets HTML, the reader, escapes the book text first and adds only its own tags. | `frontend/src/lib/book.ts` |
| CSRF | The API reads the sign-in token from the `Authorization` header, not from a cookie, so another site can't make a signed-in request. CORS allows only the configured origins. | `app.ts` |
| CSV exports | Text that a spreadsheet would run as a formula gets a leading apostrophe. Exports are staff only. | `routes/reports.ts`, `routes/inventory.ts` |
| Money and circulation | Checkout, return, renewal, holds, payments and waivers run in database transactions with row locks, so two desks can't lend one copy or take one payment twice. Payments are repeat-safe with a request key. | `routes/circulation.ts`, `routes/fines.ts` |
| Audit log | Lending, returns, holds, fines, payments, waivers, copy changes, member status changes and announcements are recorded with who did them and when. | `model.ts` `record()` |
| Migrations | Numbered and only ever added to. Every one in Phase 3 adds tables, columns or indexes and says how to roll it back. | `migrations.ts` |
| Test data | Tests run on an in-memory database (PGlite) that starts empty each time. Nothing in the tests reaches a real database. | `server/test/support.ts` |

## Known limits

- **Signing out everywhere.** A sign-in token stays valid until it expires (`JWT_TTL_HOURS`), even after a password
  change. Deleting an account, or suspending it from borrowing, takes effect at once.
- **Network address.** The address limit uses the first `X-Forwarded-For` address the hosting platform passes on.
  Where no address is passed, only the per-email sign-in limit applies.
- **Demo site.** The demo runs entirely in the visitor's browser with sample data, so the server's rate limits and
  headers don't apply there.
