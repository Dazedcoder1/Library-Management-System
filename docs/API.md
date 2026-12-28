# Shelfwise REST API

Base path: `/api`. JSON everywhere. Dates are ISO‑8601 strings (`Instant`, e.g. `2026-12-14T10:00:00.000Z`; `LocalDate` as `2026-12-14`). Money is a JSON number in the library's currency (see settings).

The API runs as a Neon Function (`server/`). `GET /api/health` answers `{ "status": "UP" }`.

## Auth

JWT bearer tokens. Send `Authorization: Bearer <token>`.

Roles: `ADMIN`, `LIBRARIAN`, `MEMBER`. "Staff" means ADMIN or LIBRARIAN.

| Method | Path | Who | Body / notes |
|---|---|---|---|
| GET | `/auth/setup` | public | → `{needsSetup, demoAccounts}`. `needsSetup` is true while the library has no accounts |
| POST | `/auth/setup` | public | `{fullName, email, password (8+), libraryName?}` → `AuthResponse`. Creates the first ADMIN and signs in; 409 once any account exists |
| POST | `/auth/register` | public | `{fullName, email, password, phone?}` → `AuthResponse` (creates a MEMBER) |
| POST | `/auth/login` | public | `{email, password}` → `AuthResponse` |
| GET | `/auth/me` | any | → `User` |
| PUT | `/auth/me` | any | `{fullName, phone?}` → `User` |
| POST | `/auth/me/password` | any | `{currentPassword, newPassword}` → 204 |

`AuthResponse`: `{ token: string, expiresAt: Instant, user: User }`

`User`:
```
{ id, email, fullName, phone, role, cardNumber, status: "ACTIVE"|"SUSPENDED", createdAt,
  activeLoans: number, overdueLoans: number, outstandingFines: number }
```

## Errors

Every error returns `{ status, error, message, fieldErrors?: { [field]: message } }` with the matching HTTP code (400 validation, 401, 403, 404, 409 business rule).

## Pagination

`?page=0&size=20` (page is 0‑based). Paged responses: `{ content: T[], page, size, totalElements, totalPages }`.

## Catalogue (books)

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/books` | public | query: `q` (title/author/isbn/tags), `genre`, `language`, `available` (true = has an available copy), `yearFrom`, `yearTo`, `sort` = `title` \| `newest` \| `popular` \| `rating` \| `recent` (recently added, default), `page`, `size` → `Page<BookSummary>` |
| GET | `/books/genres` | public | → `[{ genre, count }]` |
| GET | `/books/{id}` | public | → `BookDetail` (the `my*` fields are filled only when signed in) |
| GET | `/books/{id}/similar` | public | → `BookSummary[]` (up to 6, same genre or author) |
| POST | `/books` | staff | `BookRequest` → `BookDetail` |
| PUT | `/books/{id}` | staff | `BookRequest` (copies ignored) → `BookDetail` |
| DELETE | `/books/{id}` | staff | 409 if any copy is on loan |
| POST | `/books/{id}/copies` | staff | `{ count: 1..50, shelfLocation? }` → `Copy[]` |
| PATCH | `/copies/{id}` | staff | `{ status?, shelfLocation?, condition? }` → `Copy` (status may be AVAILABLE, DAMAGED, LOST, WITHDRAWN; not while on loan. condition is NEW, GOOD, FAIR or POOR and doesn't change whether it can be lent) |
| GET | `/inventory/summary` | staff | `{ titles, copies, byStatus: { AVAILABLE, ON_LOAN, ON_HOLD_SHELF, DAMAGED, LOST, WITHDRAWN }, byCondition: { NEW, GOOD, FAIR, POOR } }` (condition counts leave out lost and withdrawn copies) |
| GET | `/copies` | staff | `?q=&status=&condition=&shelf=&genre=&sort=title\|barcode\|shelf\|status\|newest\|oldest&page=&size=` → `Page<InventoryCopy>` (a `Copy` plus `bookId, bookTitle, bookAuthors, isbn, genre, loanCount`). `q` matches barcode, title, author or ISBN |
| GET | `/copies/export` | staff | same filters → CSV `barcode,title,authors,isbn,genre,status,condition,shelfLocation,acquiredAt,timesLent` |
| GET | `/copies/{id}/loans` | staff | the copy's lending history, newest first, up to 100 → `CopyLoan[]` |
| POST | `/copies/bulk` | staff | `{ ids: number[] (1..200), shelfLocation?, clearShelf?, condition?, status?: AVAILABLE\|DAMAGED\|WITHDRAWN }` → `{ updated }`. All or nothing: 409 naming the copies when any is on loan and a status is set |
| DELETE | `/copies/{id}` | staff | 409 if on loan |
| GET | `/books/export` | staff | CSV download (`text/csv`) |
| GET | `/isbn/{isbn}` | staff | checks the ISBN-10 or ISBN-13 (400 with `fieldErrors.isbn` when the check digit or length is wrong), then asks the metadata provider (Open Library) from the server → `{ isbn, provider, found, metadata: { title, subtitle, authors, publisher, publishedDate, publishedYear, description, language, pages, coverUrl, subjects[] } \| null, existing: { id, title, authors } \| null }`. `existing` is a book already saved under either form of the ISBN. Nothing is saved. Answers are kept for a day (an hour for no record); each person may reach the provider 20 times a minute and the server 60 (429 past that). 502 or 503 when the provider fails or is busy |
| POST | `/books/import` | staff | multipart `file` (CSV with header `isbn,title,subtitle,authors,publisher,publishedYear,genre,language,pages,description,coverUrl,tags,copies,readUrl`) → `{ imported, skipped, errors: string[] }`. With `?dryRun=true` every row is checked and nothing is saved; the answer adds `dryRun: true` |
| POST | `/books/{id}/cover` | staff | multipart `file` (JPG, PNG, WebP or GIF, up to 5 MB) stores the picture and points `coverUrl` at it → `BookDetail` |
| POST | `/books/{id}/file` | staff | multipart `file` (PDF, EPUB or plain text, up to 50 MB) replaces the book's file → `BookDetail` |
| DELETE | `/books/{id}/file` | staff | removes the book's file → `BookDetail` |
| GET | `/books/{id}/file` | signed in | → `{ url, name, type, size, expiresAt }`, a download link that works for 15 minutes; 404 when the book has no file |
| GET | `/files/covers/{name}` | public | an uploaded cover (redirects to the bucket when S3 is used) |
| GET | `/files/download` | link holders | the signed link that `/books/{id}/file` gives when files are kept on the server; 403 once it has expired |
| GET | `/books/{id}/reviews` | public | → `Review[]` newest first |
| POST | `/books/{id}/reviews` | member | `{ rating: 1..5, comment? }` creates or updates own review → `Review` |
| DELETE | `/reviews/{id}` | owner or staff | 204 |

`BookSummary`:
```
{ id, isbn, title, subtitle, authors, genre, language, publishedYear, coverUrl,
  totalCopies, availableCopies, averageRating (0 when none), ratingCount }
```

`BookDetail` = `BookSummary` + :
```
{ publisher, pages, description, tags: string[], readUrl (free online edition, or null), createdAt,
  copies: Copy[], holdQueueLength,
  myHold: Hold | null, myLoan: Loan | null, myReview: Review | null,
  file: { name, type, size } | null }
```

`BookRequest`:
```
{ isbn?, title (required), subtitle?, authors (required, comma separated), publisher?, publishedYear?,
  genre?, language?, pages?, description?, coverUrl?, readUrl? (http or https only), tags?: string[], copies?: number (initial copies on create, default 1),
  shelfLocation? }
```

`Copy`: `{ id, barcode, status: "AVAILABLE"|"ON_LOAN"|"ON_HOLD_SHELF"|"DAMAGED"|"LOST"|"WITHDRAWN", shelfLocation, acquiredAt, dueAt? (when on loan) }`

`Review`: `{ id, bookId, rating, comment, memberName, createdAt, mine: boolean }`

## Users / members (staff)

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/users` | staff | `q` (name/email/card), `role`, `status`, `standing` = `loans` \| `overdue` \| `fines` (only members with books out, overdue books or unpaid fines), `sort` = `name` (default) \| `newest` \| `oldest` \| `loans` \| `overdue` \| `fines`, `page`, `size` → `Page<User>` |
| GET | `/users/{id}` | staff | → `User` |
| GET | `/users/by-card/{cardNumber}` | staff | → `User` |
| POST | `/users` | staff | `{ fullName, email, phone?, password, role? }` → `User`. Only ADMIN may set a role other than MEMBER. |
| PUT | `/users/{id}` | staff | `{ fullName, phone?, status, role? }` → `User`. Role changes are ADMIN only. |
| DELETE | `/users/{id}` | ADMIN | 409 if active loans or unpaid fines |
| GET | `/users/{id}/eligibility` | staff | whether the member can borrow now, by the desk's rules → `{ canBorrow, problems: string[], activeLoans, maxActiveLoans, loansLeft, overdueLoans, outstandingFines, fineBlockThreshold \| null, loanDays, maxRenewals }`. Changes nothing |
| GET | `/users/{id}/activity` | staff | audit trail entries about the account or by the member, newest first, `?limit=` up to 100 → `ActivityEntry[]` |
| POST | `/users/{id}/suspend` | staff | `{ reason? }` (up to 200 characters, kept in the activity) → `User`. 409 for your own account or one already suspended; only ADMIN may suspend staff |
| POST | `/users/{id}/reactivate` | staff | `{ reason? }` → `User`. Same limits as suspending |

## Circulation (loans)

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/loans` | staff | Transaction history. `status` = `ACTIVE` \| `OVERDUE` \| `RETURNED` \| `LOST` \| `ALL` (default ACTIVE), `memberId`, `bookId`, `librarianId` (issued or checked in by), `condition` = `GOOD` \| `DAMAGED` \| `LOST`, `q`, `dates` + `from` / `to`, `sort` + `dir`, `page`, `size` → `Page<Loan>` |
| GET | `/loans/librarians` | staff | everyone who has issued or checked in a loan, for the librarian filter → `[{ id, fullName }]` |
| GET | `/loans/{id}` | staff or the borrower | `Loan` plus `renewalHistory: [{ renewedAt, renewedByName, byMember, oldDueAt, newDueAt }]` and `fines: Fine[]` |
| GET | `/loans/{id}/renewal` | staff or the borrower | changes nothing → `{ loan, eligible, problems[], newDueAt, renewalDays, renewalsLeft, waitingHolds }` |
| POST | `/loans/checkout/preview` | staff | `{ memberId?, cardNumber?, barcode }`, changes nothing → `CheckoutPreview` |
| POST | `/loans/checkout` | staff | `{ memberId?, cardNumber?, barcode }` → 201 `Loan`. Checking out a copy that sits on the hold shelf for this member fulfils the hold. 409 with the first problem the preview would show. |
| POST | `/loans/{id}/renew` | staff or the borrower | → `Loan`. 409 with the first reason from `/loans/{id}/renewal` (overdue, no renewals left, someone else is waiting, borrowing blocked). |
| POST | `/loans/return/preview` | staff | `{ barcode }`, changes nothing → `{ loan, daysLate, overdueFine, nextInLine }` (`nextInLine` is the next waiting member's name, or null) |
| POST | `/loans/{id}/return` | staff | optional `{ condition?, damageCharge?, note? }` → `ReturnResult` |
| POST | `/loans/return` | staff | `{ barcode, condition?, damageCharge?, note? }` → `ReturnResult` |
| POST | `/loans/{id}/lost` | staff | marks the copy lost and charges the lost item fee → `Loan` |

Search and filters for `GET /loans`:
- `q` matches the title, the member's name, the copy barcode or the library card number. A receipt reference such as `TX-000123` finds that loan.
- `dates` picks which date the range applies to: `checkedOut` (default), `due` or `returned`. `from` is inclusive and `to` is exclusive, both ISO instants. A bad key, a date that isn't a date or a range that ends before it starts answers 400.
- `sort` = `due` \| `checkedOut` \| `returned` \| `title` \| `member`, `dir` = `asc` \| `desc` (default desc). Without `sort`, active and overdue loans come soonest due first and the rest newest first.

Return options: `condition` is `GOOD` (default) or `DAMAGED`. `damageCharge` (above zero) adds a damage fine and is only allowed with `DAMAGED`. `note` is up to 500 characters.

`Loan`:
```
{ id, bookId, bookTitle, bookAuthors, coverUrl, copyId, barcode,
  memberId, memberName, memberCard,
  checkedOutAt, dueAt, returnedAt, renewals, maxRenewals,
  status: "ACTIVE"|"RETURNED"|"LOST", overdue: boolean, daysOverdue, accruedFine,
  canRenew: boolean, renewBlockedReason (or null),
  issuedByName, returnedByName, returnCondition: "GOOD"|"DAMAGED"|"LOST"|null }
```

`CheckoutPreview`:
```
{ member: { id, fullName, cardNumber, status, activeLoans, overdueLoans, outstandingFines },
  copy: { id, barcode, status, shelfLocation, bookId, bookTitle, bookAuthors, coverUrl },
  dueAt, loanDays, maxActiveLoans, fulfilsHold: boolean,
  problems: string[] }   // empty when the issue can go ahead
```

`ReturnResult`: `{ loan: Loan, fine: Fine | null, damageFine: Fine | null, holdReadyFor: { holdId, memberName } | null }`

## Holds

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/holds` | staff | `status` = `WAITING` \| `READY` \| `FULFILLED` \| `CANCELLED` \| `EXPIRED` \| `ALL` (default: the active ones, WAITING and READY), `q` (book title, author, member name or card), `sort` = `queue` (default: ready first, then each line in the order people joined) \| `oldest` \| `newest` \| `expiring` \| `book`, `memberId`, `page`, `size` → `Page<Hold>` |
| GET | `/holds/summary` | staff | → `{ waiting, ready, active, expiringWithinDay, expired, cancelled, fulfilled, averageWaitDays \| null, waitSample }`. The average wait is from placing a hold to its copy being ready, over holds made ready in the last 90 days |
| POST | `/holds` | member (self) or staff (`memberId`) | `{ bookId, memberId? }` → `Hold`. If a copy is free it goes straight to READY and that copy is put on the hold shelf. |
| DELETE | `/holds/{id}` | owner or staff | cancels → 204 |
| POST | `/holds/{id}/cancel` | owner or staff | `{ reason? }` (up to 200 characters) → `Hold`. When staff cancel a member's hold the member gets a notice with the reason |
| POST | `/holds/{id}/ready` | staff | puts a WAITING hold on the hold shelf with a free copy → `Hold`. 409 when someone is ahead in the queue or no copy is on the shelf: it never skips the queue |
| POST | `/holds/expire` | staff | expires ready holds whose pickup time has passed, now rather than at the next scheduled run → `{ expired }` |
| POST | `/holds/{id}/checkout` | staff | lends the reserved copy to the hold's member → `Loan` |

`Hold`:
```
{ id, bookId, bookTitle, bookAuthors, coverUrl, memberId, memberName, memberCard,
  status: "WAITING"|"READY"|"FULFILLED"|"CANCELLED"|"EXPIRED",
  placedAt, readyAt, expiresAt, position (1-based queue position while WAITING, else 0), copyBarcode }
```

## Fines and payments

Amounts are decimals with at most two places, kept in hundredths on the server so sums stay exact. Shelfwise records
payments taken at the desk; it doesn't take card or online payments itself.

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/fines` | staff | `status` = `UNPAID` \| `PAID` \| `WAIVED` \| `ALL` (default UNPAID), `memberId`, `reason` = `OVERDUE` \| `LOST` \| `DAMAGE` \| `OTHER`, `q` (member name, card, book title or note), `sort` = `newest` (default) \| `oldest` \| `largest` (most still owed) \| `member`, `page`, `size` → `Page<Fine>` |
| GET | `/fines/summary` | staff | `from`, `to` (yyyy-mm-dd in the library's time zone, both included; default the last 30 days, up to a year) → `FineSummary` |
| GET | `/fines/{id}` | staff | → `{ fine: Fine, payments: FinePayment[] }`, payments oldest first |
| POST | `/fines` | staff | `{ memberId, amount, reason: "OVERDUE"|"LOST"|"DAMAGE"|"OTHER", note? }` → `Fine`. 403 for a charge on your own account |
| POST | `/fines/{id}/pay` | staff | `{ amount?, method?: "CASH"|"CARD"|"TRANSFER"|"OTHER", reference?, requestKey? }` → `{ fine: Fine, payment: FinePayment }`. With no amount it pays what is left; a smaller amount is a part payment, and more than is owed is a 400 on `amount`. The same `requestKey` again returns the first payment instead of taking another (409 if it was used for a different fine). 409 once the fine is settled |
| POST | `/fines/{id}/waive` | staff | `{ note? }` → `Fine`. Waives what is still owed; anything already paid stays paid. 403 for a fine on your own account |
| GET | `/payments` | staff | `memberId`, `page`, `size` → `Page<FinePayment>`, newest first |
| GET | `/payments/{id}` | staff or the member who paid | → `FinePayment`, for its receipt |

`Fine`: `{ id, memberId, memberName, memberCard, loanId, bookTitle, amount, paidAmount, balance, reason, status, note, createdAt, resolvedAt, resolvedByName }`.
A part-paid fine stays `UNPAID` with `paidAmount` above zero; `balance` is what is still owed, and 0 once paid or waived.
Unpaid totals everywhere (a member's fines, borrowing blocks, the dashboard) count the balance, not the whole charge.

`FinePayment`: `{ id, fineId, memberId, memberName, memberCard, amount, method, reference, balanceAfter, fineAmount, fineReason, bookTitle, receivedByName, paidAt }`

`FineSummary`: `{ from, to, outstanding: { count, amount }, partlyPaid, outstandingOverdue, outstandingLost, outstandingOther, charged: { count, amount }, collected: { count, amount }, paidInFull, waived: { count, amount } }`.
`collected` counts payments taken in the period; fines paid before payments were recorded one by one count as one payment of the whole amount.
`waived` counts what was still owed when each fine was waived.

Every charge, payment and waiver goes into the activity log with the staff member's name.

## Reports

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/reports/{kind}` | staff | `kind` = `circulation` \| `inventory` \| `members` \| `financial`; `from`, `to` (yyyy-mm-dd in the library's time zone, both included; default the last 30 days, up to a year); `group` = `day` \| `week` \| `month` (default: days up to a month, weeks up to about four months, months beyond) → `Report`. Add `format=csv&table={key}` for one table as a CSV file (default the first table) |

`Report`: `{ kind, title, from, to, group, currency, generatedAt, figures: ReportFigure[], tables: ReportTable[] }`.
`ReportFigure`: `{ label, value, kind: "number"|"money", hint }`. `ReportTable`: `{ key, title, note, columns: ReportColumn[], rows }`, where each row maps a column's `key` to a value.
`ReportColumn`: `{ key, label, kind: "text"|"number"|"money"|"date"|"datetime"|"percent" }`. A `date` is either a day (yyyy-mm-dd, the start of a day, week or month) or a timestamp.

Weeks start on Monday. Member reports name members only by library card. In CSV files, text that a spreadsheet would run as a formula (starting with `=`, `+`, `-`, `@`, a tab or a carriage return) gets a leading apostrophe.

Tables by report: circulation `activity`, `mostBorrowed` (top 20), `overdue` (now, up to 500); inventory `availability`, `condition`, `growth`, `lowCirculation` (up to 50); members `registrations`, `status`, `mostActive` (top 20, by card), `lateReturns` (by days late); financial `collection`, `outstanding`, `methods`, `payments`.

## My account (signed-in user)

| Method | Path | Notes |
|---|---|---|
| GET | `/me/summary` | `{ activeLoans, overdueLoans, holdsReady, holdsWaiting, outstandingFines, dueSoon }` |
| GET | `/me/loans` | `status` = `ACTIVE` (default) \| `HISTORY` → `Loan[]` |
| GET | `/me/holds` | active holds → `Hold[]` |
| GET | `/me/fines` | all own fines → `Fine[]` |
| GET | `/me/payments` | own payments, newest first, up to 100 → `FinePayment[]` |

## Reading

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/books/{id}/text` | public | `{ bookId, title, authors, text, chapters: [{ title, offset }], sourceUrl }`. 404 when the book has no free text, 403 when reading is turned off |
| GET | `/me/reading` | signed in | `Reading[]`, most recent first |
| PUT | `/me/reading/{bookId}` | signed in | `{ position, percent }` saves your place; 98% or more marks the book finished → `Reading` |
| DELETE | `/me/reading/{bookId}` | signed in | 204 |
| GET | `/me/stats` | signed in | `{ readingGoal, finishedThisYear, finishedTotal, inProgress, saved }` |
| PUT | `/me/goal` | signed in | `{ goal }` (1 to 1000, or null to clear) → stats |
| GET | `/me/favorites` | signed in | `BookSummary[]` |
| PUT / DELETE | `/books/{id}/favorite` | signed in | 204 |

`Reading`: `{ bookId, title, authors, coverUrl, genre, position, percent, startedAt, updatedAt, finishedAt }`

`BookDetail` also has `readable` (the app can show the text), `favorite` and `myProgress` (percent, or null).

### Highlights and notes

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/me/highlights` | signed in | `bookId?` for one book, otherwise your newest 500 → `Highlight[]` |
| POST | `/me/highlights` | signed in | `{ bookId, startBlock, startChar, endBlock, endChar, quote (up to 5000), note? (up to 5000), color? }` → 201 `Highlight` |
| PATCH | `/me/highlights/{id}` | owner | `{ note?, color? }` → `Highlight` |
| DELETE | `/me/highlights/{id}` | owner | 204 |

`Highlight`: `{ id, bookId, title, authors, startBlock, startChar, endBlock, endChar, quote, note, color: "yellow"|"green"|"blue"|"pink", createdAt, updatedAt }`. The colour defaults to yellow.

### Reading challenges

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/challenges` | signed in | members see current and upcoming challenges and ones that ended in the last 30 days; staff see all (up to 100) → `Challenge[]` |
| POST | `/challenges` | staff | `{ title (up to 120), description? (up to 1000), goal (1 to 500 books), startsOn, endsOn }` with dates as `YYYY-MM-DD` → 201 `Challenge` |
| DELETE | `/challenges/{id}` | staff | 204 |
| PUT / DELETE | `/challenges/{id}/join` | signed in | joins or leaves → `Challenge` |

`Challenge`: `{ id, title, description, goal, startsOn, endsOn, status: "UPCOMING"|"ACTIVE"|"ENDED", members, joined, finished, leaders: [{ name, finished, you }] }` (top 10 leaders)

### Ask a librarian

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/librarian` | public | `{ enabled, dailyLimit }`. When `enabled` is false the app answers questions by keyword search only. |
| POST | `/librarian` | signed in | AI answers are not switched on yet: answers 503 "The AI librarian isn't switched on for this library yet." |

## Admin portal (ADMIN)

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/overview` | `{ users, books, reading, reviews, signupsByDay[30], mostRead[] }` |
| GET | `/admin/storage` | `{ kind: "neon"\|"s3"\|"memory", location, bookFiles, uploadedCovers }` |
| GET | `/admin/activity` | `q`, `action`, `page`, `size` → `Page<Activity>` |
| GET | `/admin/activity/actions` | the kinds of activity in the log |
| GET | `/admin/reviews` | `q`, `rating`, `page`, `size` → `Page<{ id, bookId, bookTitle, memberId, memberName, rating, comment, createdAt }>` |
| POST | `/admin/users/{id}/password` | `{ newPassword }` (8+ characters) → 204 |
| POST | `/admin/books/bulk` | `{ ids[], action: "DELETE"\|"SET_GENRE"\|"ADD_COPY", genre? }` → `{ done, skipped, errors[] }` |
| POST | `/admin/gutenberg` | `{ gutenbergId, copies? }` adds a public-domain book → 201 `BookDetail` |
| GET | `/admin/texts` | `{ freeBooks, stored, running, queued, done, failed, lastError }` |
| POST | `/admin/texts` | `{ limit }` downloads that many missing texts in the background → status |

## Notifications

Everyone signed in sees their own notifications. Librarians and admins also get staff alerts, one copy each.

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/notifications` | signed in | newest 50 → `Notification[]` |
| GET | `/notifications/history` | signed in | `category` (`personal` or a staff alert type), `unread=true`, `page`, `size` → `Page<Notification>`, newest first |
| GET | `/notifications/counts` | signed in | unread → `{ unread, byType: { [type]: count } }` |
| GET | `/notifications/unread-count` | signed in | `{ count }` |
| POST | `/notifications/{id}/read` | signed in | 204 |
| POST | `/notifications/read-all` | signed in | `category` (optional) marks only that kind; 204 |
| POST | `/staff/announcements` | admin | `{ title, message }` → 201 `{ sent }`; every active librarian and admin gets it |

`Notification`: `{ id, type, title, message, link, read, createdAt }`. Member types: `DUE_SOON`, `OVERDUE`, `HOLD_PLACED`, `HOLD_READY`, `HOLD_REMINDER`, `HOLD_EXPIRED`, `HOLD_CANCELLED`, `FINE`, `INFO`.

Staff alert types, and when they are sent:

| Type | When |
|---|---|
| `STAFF_OVERDUE` | the scheduled job finds loans that went overdue since its last run (one alert for all of them) |
| `STAFF_HOLD_REQUEST` | someone places a hold that has to wait |
| `STAFF_AWAITING` | a copy goes onto the hold shelf for someone |
| `STAFF_EXPIRING` | a ready hold has less than a day left to collect |
| `STAFF_INVENTORY` | people are waiting for a book with no copy that could be lent |
| `STAFF_DAMAGED` | a copy comes back damaged or is marked damaged |
| `STAFF_LOST` | a copy is marked lost |
| `STAFF_PAYMENT` | a payment is taken or a fine waived |
| `STAFF_ANNOUNCE` | an admin messages all staff |

Alerts name members by library card only. Whoever did the thing doesn't get the alert about it. Each alert has a key, so the same alert never reaches anyone twice.

## Staff preferences

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/me/preferences` | staff | → `StaffPreferences` (the defaults until something is saved) |
| PUT | `/me/preferences` | staff | any of the fields below; the rest keep their values → `StaffPreferences` |

`StaffPreferences`: `{ tableDensity: "comfortable"|"compact", catalogueView: "grid"|"list", circulationTab: "ACTIVE"|"OVERDUE"|"RETURNED"|"LOST"|"ALL", dashboardRange: "7"|"30"|"90"|"365", mutedAlerts: StaffAlertType[], reduceMotion, largerText }`. A muted alert kind is not sent to that person; `STAFF_ANNOUNCE` can't be muted. Lending rules stay in the admin-only `/settings`.

## Dashboard (staff)

`GET /dashboard` →
```
{ totals: { titles, copies, availableCopies, titlesOnLoan, members, activeLoans, overdueLoans, dueToday,
            holdsWaiting, holdsReady, outstandingFines },
  loansByDay: [{ date: "2026-12-01", checkouts, returns }]   // last 30 days, oldest first
  popularBooks: [{ bookId, title, authors, coverUrl, loans }] // top 5 by loans, last 90 days
  genreBreakdown: [{ genre, count }],                         // titles per genre
  recentActivity: [{ id, actorName, action, details, createdAt }] } // newest 15
```

`GET /dashboard/analytics` takes `from` and `to` (`YYYY-MM-DD`, default the last 30 days, at most a year, ending no later than today) and an optional `genre` →
```
{ from, to, genre,
  summary: { checkouts, returns, holdsPlaced, newMembers },
  days: [{ date, checkouts, returns, overdue, holdsPlaced }],
  months: [{ month, checkouts, returns }],
  popularBooks: [{ bookId, title, authors, coverUrl, loans }],
  activeMembers: [{ memberId, name, loans }],
  genres: [{ genre, titles, checkouts }],
  inventory: [{ status, count }],                              // copies by status
  holdDemand: [{ bookId, title, authors, coverUrl, waiting, availableCopies }] }
```

`GET /dashboard/activity` takes `category` = `all` (default) \| `circulation` \| `reservations` \| `members` \| `fines` \| `inventory` and `limit` (1 to 50, default 20) → `[{ id, actorName, action, details, createdAt, entityType, entityId }]`, newest first.

## Settings

| Method | Path | Who |
|---|---|---|
| GET | `/settings` | public |
| PUT | `/settings` | ADMIN |

`Settings`:
```
{ libraryName, currency (ISO code, e.g. "INR"), loanDays, renewalDays, maxRenewals, maxActiveLoans,
  finePerDay, maxFinePerLoan, lostItemFee, holdPickupDays, fineBlockThreshold,
  announcement (up to 500 characters, or null), allowRegistration, readerEnabled }
```
A member whose unpaid fines reach `fineBlockThreshold` can't borrow, renew or place holds until they pay.
When `allowRegistration` is false, `POST /auth/register` answers 403 and only staff can create accounts.

## Housekeeping

`POST /jobs/housekeeping` (outside `/api`, no sign-in) expires holds nobody collected, sends due-soon and overdue
reminders, and carries on a book-text download that stopped part way. Neon's schedule calls it every 15 minutes.
It only does what is already due, so an extra call does no harm. Answers `{ expired, reminders, textsResumed }`.

## Demo accounts

The browser-only demo site (no server) has sample sign-ins:

| Role | Email | Password |
|---|---|---|
| Admin | `admin@library.local` | `admin123` |
| Librarian | `librarian@library.local` | `librarian123` |
| Member | `member@library.local` | `member123` |

A real library on Neon has none: the first visitor creates the admin on the setup page.
