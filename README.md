# Shelfwise

**A modern library management system: a catalogue of about 10,000 free books you can read in the browser, self-service accounts for members, and a full workspace for librarians and admins.**

[![CI](https://github.com/Dazedcoder1/Library-Management-System/actions/workflows/ci.yml/badge.svg)](https://github.com/Dazedcoder1/Library-Management-System/actions/workflows/ci.yml)
[![Website](https://github.com/Dazedcoder1/Library-Management-System/actions/workflows/pages.yml/badge.svg)](https://github.com/Dazedcoder1/Library-Management-System/actions/workflows/pages.yml)

**Live demo:** [dazedcoder1.github.io/Library-Management-System](https://dazedcoder1.github.io/Library-Management-System/)

![The librarian's Overview dashboard](docs/screenshots/overview.webp)

## Contents

- [Try the demo](#try-the-demo)
- [Screenshots](#screenshots)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Run it on your computer](#run-it-on-your-computer)
- [Setting up the library](#setting-up-the-library)
- [Deploy on Neon](#deploy-on-neon)
- [Configuration](#configuration)
- [Tests](#tests)
- [Free book catalogue](#free-book-catalogue)
- [API](#api)
- [Project structure](#project-structure)
- [Roadmap](#roadmap)
- [History](#history)

## Try the demo

The website runs as a demo until a server is connected (see [Deploy on Neon](#deploy-on-neon)). The demo works entirely in your browser with sample data: nothing you do leaves your browser, and **Reset demo data** at the top of every page starts it fresh. Please don't use a real password there.

Sign in with one of the sample accounts:

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@library.local` | `admin123` |
| Librarian | `librarian@library.local` | `librarian123` |
| Member | `member@library.local` | `member123` |

These accounts exist only in the demo. A real library starts with no accounts and asks you to create the admin on first run.

## Screenshots

| Discover | Circulation desk |
| --- | --- |
| ![Discover page with search, book of the day and genre shelves](docs/screenshots/discover.webp) | ![Circulation desk with issue, return and the transaction list](docs/screenshots/circulation.webp) |

![The reader showing a two-page spread of Pride and Prejudice with its illustrations](docs/screenshots/reader.webp)

## Features

### For members

- **Discover:** a big search box, book of the day, "continue reading", a **Surprise me** button, genre tiles and shelves of popular, free, paid and top-rated books.
- **About 10,000 free books** from Project Gutenberg across 24 genres, read in full inside the app with **Read now**.
- **A reader that feels like a book:** typeset pages you turn with a click, the arrow keys or a swipe, a two-page spread on wide screens, a chapter list, and your place saved as you read.
  - 11 fonts, including Literata, Garamond, Baskerville and OpenDyslexic, plus text size, line spacing, margins and alignment.
  - Five page colours: white, paper, sepia, dusk and night.
  - Illustrated books show their pictures in place, with captions, from Project Gutenberg's illustrated editions.
- **Listen mode:** the reader reads the book aloud with the voices already on your device, at the speed you choose.
- **Highlights and notes:** highlight passages in four colours, add notes, and turn a quote into a picture to share.
- **Install and read offline:** install Shelfwise like an app, and books you've opened keep working without a connection.
- **Goals, badges and challenges:** a yearly reading goal, badges for reading streaks and for exploring genres, and reading challenges set by the library, with a leaderboard.
- **My shelf:** books in progress, finished and saved.
- **Paid books:** a separate shelf of books with a price and an optional link to buy them from a shop. Shelfwise takes no payments itself.
- **Catalogue search** by title, author, ISBN or tag, with filters for genre, language, year and availability.
- **Book pages** with cover art, availability by copy, "more like this", star ratings and reviews.
- **Holds** on books that are out, with your place in the queue.
- **My account:** loans with due dates, renewals, holds, fines, and a library card with a barcode you can print.
- **Notifications** when a hold is ready, a loan is due soon or a loan is overdue.
- **Staff notification centre:** librarians and admins get alerts for books that went overdue, new holds, books waiting on the hold shelf and holds about to run out, books people wait for with no copy to lend, damaged and lost copies, and payments and waivers, plus messages an admin sends all staff. Alerts are grouped by kind with unread counts, can be marked read one kind at a time, link to the record they're about, and never arrive twice. Members appear only by library card.
- **Staff settings:** every librarian and admin has their own preferences under Settings: compact or comfortable tables, whether Book inventory opens as covers or a list, which tab the circulation desk opens on, the Overview's default dates, which kinds of alert they get, and display options (theme, no animations, larger text). They follow the person to any device. Admins also find the library's lending rules there, which only admins can change.
- **Security:** sign-in is refused for a while after repeated wrong passwords, bulk sign-ups from one address are limited, API answers carry safe headers and aren't cached, and members can never open each other's records. [docs/SECURITY.md](docs/SECURITY.md) has the full review, and [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md) checks the workspace against the brief.
- **Speed:** every staff list pages on the server, searches wait for a pause in typing and drop an answer that typing has overtaken, results stay cached for 30 seconds, pages load only when opened, and the database has indexes for the date ranges reports read and for searching titles, authors and names by any part of a word.
- **Hindi and Bengali:** the site's own text in English, हिन्दी or বাংলা. Book texts and titles stay in their own language.
- **Ask a librarian:** describe what you'd like to read and get matching books from the catalogue by keyword.

### For librarians: the workspace

- **Navigation:** a grouped sidebar you can collapse, breadcrumbs, a command palette (Ctrl+K or ⌘K) and keyboard shortcuts. Press `g` then a letter to jump (`g o` Overview, `g c` Circulation desk, `g i` Book inventory, `g k` Manage copies, `g m` Members, `g r` Reservations, `g f` Fines, `g p` Reports, `g n` Notifications, `g s` Settings), and `?` to list them all.
- **Overview dashboard:**
  - 10 key numbers, each with a plain definition: titles, physical copies, available copies, titles on loan, active loans, overdue loans, pending reservations, ready for pickup, registered members and outstanding fines.
  - Analytics for the last 7, 30 or 90 days, 12 months or any dates you pick, filtered by genre. Charts cover checkouts and returns, overdue loans, popular books, active members, genres, copies by status and books with the longest hold queues. Every chart has a table version for screen readers.
  - A live activity feed you can filter by circulation, reservations, members, fines or inventory.
  - Seven quick actions: issue a book, return a book, register a book, add a physical copy, find a member, view overdue loans and manage reservations.
- **Circulation desk:**
  - **Issue:** scan the member's card and the copy's barcode, see any problem (account suspended, unpaid fines, too many books out, a copy of this title already on loan) and confirm.
  - **Return:** scan a copy to see its loan, how late it is, the fine and who is next in the hold queue, then confirm. Mark a book as damaged and add a charge.
  - The desk records which librarian issued and returned each loan.
- **Renewals:** one set of renewal rules for members and the desk, with every reason a loan can't be renewed shown in plain words, and a confirmation that shows the new due date. Renewal history shows whether the member or the desk renewed.
- **Transaction history:**
  - Search by title, member, card number, barcode or transaction reference (such as `TX-000123`).
  - Filter by issue, due or return dates, librarian, member, book and return condition.
  - Sort by due date, issue date, return date, title or member, and show 10, 20, 50 or 100 rows per page.
  - Filters stay in the page address, so a filtered view can be bookmarked or shared.
  - Open any transaction for its full detail and renewal history, and print a receipt that shows the member's card number, not their contact details.
- **Barcode and QR scanning:** scan cards, copy barcodes, ISBNs and receipts with the camera in browsers that support it (Chrome on Android, Chrome and Edge on many computers). Pick the camera, turn on the torch, or type the code instead. A code that looks like the wrong label (an ISBN in the card field, say) is shown for a second look rather than used, and a scan only fills the field: issuing, returning and paying still need their own confirm. USB barcode scanners work anywhere, since they type into the field and press Enter.
- **Book inventory:** a catalogue editor with ISBN lookup, cover uploads, book files (PDF, EPUB or text, up to 50 MB) for members to download, and copies with barcodes, shelf locations and statuses.
- **Members:** search by name, email or card, sort by name, join date, books out, overdue books or fines, and filter to members who have books out, overdue books or unpaid fines. Each profile says whether the member can borrow right now and why not, using the desk's own rules, shows loans (open one for its renewals), holds, fines and borrowing history, and has an Activity tab with every change to the account. Suspending or reactivating takes an optional reason that's kept in that activity; librarians can't suspend staff or themselves.
- **Reservations:** counts of waiting, ready, expiring, expired and cancelled holds and the average wait, with every hold searchable by book or member, filtered by status and sorted by queue order, age, pickup deadline or title. The first person waiting for a book gets the next copy back; Shelve puts a free copy on the hold shelf for them and never skips the queue. Staff can cancel with a reason the member sees, and expire overdue pickups straight away. Members are told their place in line when they reserve, when the copy is ready, on the last day to collect it, and when a hold expires or the library cancels it.
- **Fines and payments:** overdue fines per day with a cap per loan, lost-item fees and manual charges. The overview shows what is owed now, split into late fees, lost items and other charges, and what was charged, collected and waived over the last 7, 30 or 90 days or 12 months. Fines can be searched by member, card, book or note, filtered by reason and sorted by date, amount owed or member. Staff take full or part payments by cash, card, bank or UPI transfer or other, with an optional reference, and each payment gets a printable receipt that shows the library card number, not the member's name. More than is owed is refused, and a repeated submit is recorded once. Waivers take a reason, and nobody can waive or add a charge on their own account. Every payment is listed with its receipt, on the Payments tab and on each member's profile. Shelfwise records payments; it doesn't take card or online payments itself.
- **Reports:** circulation, inventory, members and money over the last 7, 30 or 90 days, 12 months or dates you pick, grouped by day, week or month. Circulation shows checkouts, returns, renewals, overdue loans and the most borrowed books. Inventory shows titles and physical copies by status and condition, collection growth and titles nobody borrowed. Members shows new members, membership status, the most active borrowers and how late books come back, naming members only by library card. Money shows fines charged, collected and waived, what is owed by reason, payments by method and every payment. Any table downloads as CSV with the same dates, with spreadsheet formulas made plain, and the whole report prints on its own.
- **ISBN lookup:** type or scan an ISBN in the book editor and the server checks its check digit, then asks Open Library for the title, authors, publisher, year, description, language, pages, cover and subjects. A preview shows what was found beside what the form holds: empty fields are ticked, and anything that would replace what's there is left alone unless you tick it. If the ISBN (in its 10 or 13 digit form) is already in the catalogue, it says so and links that book instead. Lookups are kept for a day and limited per person, and a failed lookup leaves you to type the details in.
- **Manage copies:** every physical copy in one list, apart from the catalogue's titles, with counts by status (available, on loan, on the hold shelf, damaged, lost, withdrawn) and condition (new, good, fair, poor). Search by barcode, title, author or ISBN, filter by status, condition, genre and shelf, and sort, all on the server. Select copies to move them to a shelf, set their condition or change their status in one go; if any copy can't take the change, nothing changes. Each copy's lending history is a click away, and the list exports to CSV.
- **CSV import and export** of the catalogue. An import is checked first, row by row, and nothing is saved until you've seen which rows would be imported and which would be skipped.

### For admins: the Admin portal

- **Overview:** people, titles, free books, stored texts, readers, new accounts over 30 days and the most-read books.
- **Users:** search by role and status, change roles, suspend or reactivate, set a new password, delete.
- **Books:** select many books at once to move them to a genre, add a copy to each, or delete them.
- **Reviews:** search, filter by rating and remove.
- **Activity log:** every action in the library, searchable and filterable.
- **Free books:** add any public-domain book by its Project Gutenberg number, and store book texts in the database in the background.
- **Settings:** lending rules, an announcement shown on every page, and switches for sign-ups and online reading.

### Design

- A landing page for visitors with a red masthead, a black tab bar and black-and-white cover tiles.
- One crimson and warm-charcoal colour palette across every page, in light and dark mode.
- Animations throughout: cascading tiles, 3D book covers, numbers that count up and page turns in the reader. They switch off for anyone whose device asks for reduced motion.
- Layouts that work on phones down to 320 pixels wide.

### Under the hood

- A schedule on Neon runs every 15 minutes to send due-soon, overdue and last-day-to-collect reminders and to expire holds that weren't collected in time.
- Token-based sign-in, hashed passwords and role checks on every endpoint. CSV exports are guarded against spreadsheet formula injection.
- Uploaded covers and book files go to Neon's object storage, or to your own S3-compatible bucket (AWS S3, Cloudflare R2, MinIO). Downloads use links that stop working after 15 minutes.
- Book texts are fetched from Project Gutenberg the first time someone opens a book, then stored compressed in the library's own database.
- Database changes are made by numbered migrations that only add to the schema.

## Tech stack

| Part | Built with |
| --- | --- |
| Server | TypeScript, [Hono](https://hono.dev) and node-postgres, run as a [Neon Function](https://neon.com/docs) |
| Database | Neon Postgres |
| File storage | Neon object storage, or any S3-compatible bucket |
| Website | React 19, TypeScript, Vite 7, Tailwind CSS 4, TanStack Query, React Router, Recharts, hosted on GitHub Pages |
| Tests | Vitest, PGlite (Postgres in memory), Testing Library |
| CI | GitHub Actions: type checks, tests and builds on every push |

The database, the API, the file bucket and the 15-minute schedule are all declared in `server/neon.ts`. The website is static.

## Run it on your computer

You need **Node.js 22 or newer** and a Postgres database, such as a Neon branch or Postgres on your computer.

Start the API on http://localhost:8080:

```bash
cd server
npm install
DATABASE_URL="postgresql://user:password@host/dbname" npm run dev
```

The first start creates the tables and adds the free books. In a second terminal, start the website:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The website passes `/api` calls to the API on port 8080. Without a bucket set, uploaded files are kept in memory until the API stops.

To try the website alone with sample data and no server, run `npx vite --mode demo` in `frontend`.

## Setting up the library

A new library has no accounts and no sample data, only the free books. The first time anyone opens the website it shows **Set up your library**: enter the library's name, your name, your email and a password of at least 8 characters. That becomes the admin account and you're signed in. The setup page then closes for good. Add librarians from the Admin portal; members sign up themselves.

## Deploy on Neon

You need a [Neon](https://neon.com) account (the free plan is enough) and Node.js 22 or newer.

1. Install the Neon command line tool and sign in. The sign-in opens your browser.

   ```bash
   npm install -g neon@latest
   neon login
   ```

2. Link the `server` folder to a Neon project. To use a project you already have, pick it when asked. To make a new one near India, use Singapore:

   ```bash
   cd server
   npm install
   neon link --project-name shelfwise --region-id aws-ap-southeast-1
   ```

3. Deploy. This reads `neon.ts`, sets up the API function, the file bucket and the schedule, and prints the API's web address.

   ```bash
   neon deploy
   ```

   `neon deploy` writes the branch's settings, such as `DATABASE_URL`, to `server/.env` on your computer. That file holds a password and is never committed.

4. Open the API's address with `/api/health` on the end. It answers `{"status":"UP"}`. The first request creates the tables and adds the free books, so it can take a few seconds.

5. Point the website at the API. In GitHub, open **Settings > Secrets and variables > Actions > Variables**, add a repository variable named `API_URL` with the API's address, then run the **Website** workflow. The Pages site becomes the real library.

6. Open the website and fill in **Set up your library** to create the admin account.

To ship a new version of the API, run `neon deploy` in `server` again. `neon status` shows what is running.

### How the website and the demo are built

The **Website** workflow publishes the web app to the `gh-pages` branch on every push to `main`.

- **Real app:** when the repository variable `API_URL` is set, the workflow builds the app with `VITE_API_URL` set to it, and everything (accounts, loans, book texts, uploads) lives on Neon. The API allows the GitHub Pages address by default; set `CORS_ORIGINS` to allow others.
- **Demo:** without `API_URL`, it builds the demo, where a stand-in for the API runs in the browser (`frontend/src/demo/`) over sample data kept in localStorage. The workflow downloads book texts with `scripts/catalog/fetch-demo-texts.mjs` and ships them with the site. Build it yourself with `npm run build:demo`.

## Configuration

Neon sets `DATABASE_URL` and the bucket's keys by itself. Everything else is optional.

| Variable | Default | What it does |
| --- | --- | --- |
| `JWT_SECRET` | made by the server | Key that signs sign-in tokens. When unset, the server makes a random one and keeps it in the database. Changing it signs everyone out |
| `CORS_ORIGINS` | `https://dazedcoder1.github.io,http://localhost:5173` | Web addresses allowed to call the API, comma separated |
| `APP_TIME_ZONE` | `Asia/Kolkata` | Time zone for "due today" and the daily charts |
| `APP_JWT_TTL_HOURS` | `12` | How long a sign-in lasts, in hours |
| `APP_SEED_FREE_BOOKS` | `true` | Fill an empty catalogue with the free Project Gutenberg books. Happens once |
| `S3_BUCKET` | empty | Use your own S3 bucket, with `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and, for MinIO, `S3_PATH_STYLE=true` |
| `PORT` | `8080` | Port for `npm run dev` |

When you run the API on your computer, set any of these in your shell or in `server/.env`. On Neon, `server/neon.ts` passes `JWT_SECRET`, `CORS_ORIGINS` and `APP_TIME_ZONE` to the function; add any other variable to the `env` list there before `neon deploy`.

Lending rules, such as loan length, renewals and fines, are changed in the app under **Settings**.

## Tests

```bash
cd server && npm test          # about 74 tests: sign-in, lending rules, renewals, fines, holds, CSV, files, reader, admin, dashboard
cd frontend && npx tsc -b && npm test   # 115 tests: components, pages, the API client and helpers
```

The server tests run on PGlite, a Postgres that runs in memory, so they need no database. To also run them against a real Postgres, set `TEST_DATABASE_URL` to a user who may create databases; each test gets a database of its own.

GitHub Actions runs the type checks, both test suites and both builds on every push and pull request.

## Free book catalogue

`server/catalog/gutenberg-books.json` lists about 10,000 public-domain books from [Project Gutenberg](https://www.gutenberg.org), picked by genre and download count, each with a plain-text edition so it opens in the reader.

- A new library adds them as online editions with no paper copies. A library that started with an earlier list gets only the new books on its next start, and books its staff removed stay removed.
- The full app fetches each text the first time someone reads it.
- The demo site ships the texts of the most downloaded books, up to 800 MB, because GitHub Pages sites can be 1 GB at most. Other books open on Project Gutenberg in the demo.
- Pictures come from each book's illustrated HTML edition and load from Project Gutenberg.

To refresh the list, run the **Refresh book catalogue** workflow, or follow the steps at the top of `scripts/catalog/fetch-gutenberg.mjs` and then run `node scripts/catalog/add-to-demo-seed.mjs`.

## API

The full REST reference, with every endpoint, parameter and response, is in [docs/API.md](docs/API.md).

## Project structure

```
server/                  The API, run as a Neon Function
  neon.ts                what Neon sets up: the function, the bucket, the schedule
  functions/api.ts       the function's entry point
  src/                   lending rules, database migrations, storage
  src/routes/            one file per area: books, circulation, dashboard, reading, admin, files…
  catalog/               the bundled free books
  test/                  API tests
frontend/                React web app
  src/api/               typed API client
  src/components/        layout, staff navigation, dialogs, tables, shared UI
  src/pages/             one file per screen
  src/lib/               helpers: barcodes, date ranges, highlights, listen mode, offline
  src/i18n/              English, Hindi and Bengali text
  src/demo/              in-browser API used by the demo site
scripts/catalog/         builds the free book list and the demo's book texts
docs/API.md              REST API reference
docs/screenshots/        pictures used in this README
```

## Roadmap

The librarian workspace was built in steps, one pull request each: staff navigation, the Overview dashboard, the circulation desk, renewals, transaction history, receipts, barcode scanning, inventory, ISBN lookup, members, reservations, fines and payments, reports, the staff notification centre, staff settings, a security review, a speed pass and the remaining workflow tests. The final check against the brief, with what was left out and why, is in [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md).

## History

Version 1 was a Java console program that kept books, members and issued books in text files, with one menu for a single operator. Shelfwise is a rewrite:

- A web app for members and staff replaces the terminal menu.
- A Postgres database with migrations replaces the text files.
- The server first ran on Java and Spring Boot and now runs entirely on Neon, written in TypeScript.
- Accounts, roles, secure sign-in, copies and barcodes, due dates, renewals, holds, fines, reviews, notifications, reports, the reader and automated tests are all new.

The old code is still in the Git history.
