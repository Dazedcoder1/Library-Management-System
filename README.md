# Shelfwise: a modern library management system

Shelfwise runs a small library end to end. It has a searchable catalogue with covers and reviews, self-service accounts for members, a fast checkout and return desk for librarians, hold queues, automatic fines, reminders and a live dashboard.

It replaces the original console app, which kept data in plain text files and ran as a menu in the terminal, with a web app backed by a real database.

**Website:** [dazedcoder1.github.io/Library-Management-System](https://dazedcoder1.github.io/Library-Management-System/). Until the server is running on Neon (see [Deploy on Neon](#deploy-on-neon)), the website is a demo that runs in your browser with sample data. Once the repository variable `API_URL` points at the server, the same address becomes the real library, with real accounts kept on the server.

## Features

**For members**
- A Discover home page with a big search box, genre tiles, and shelves of popular, top-rated, new and per-genre books.
- About 10,000 public-domain books from Project Gutenberg across 24 genres. Members read the whole book right in the app with **Read now**, with no trip to another site.
- A reader built for long books: pages you turn with the arrow keys or a swipe, a chapter list, light, sepia and dark pages, serif or sans text in five sizes, and your place saved as you read. Illustrated books show their pictures in place, with their captions, taken from Project Gutenberg's illustrated edition.
- **My shelf**: books in progress, books you finished and books you saved, plus a yearly reading goal with a progress ring.
- **Book of the day**, **Continue reading** and a **Surprise me** button on the Discover page.
- Browse and search the catalogue by title, author, ISBN or tag. Filter by genre, language, year and availability, and sort by newest, most popular or highest rated.
- Book pages show cover art, availability by copy, "more like this" suggestions, star ratings and reviews.
- Place holds on books that are out. You see your place in the queue and get a notification when the book is waiting for you.
- Renew loans yourself, unless someone is waiting for the book.
- "My account" shows your loans with due dates, holds, fines and your library card number.
- In-app notifications tell you when a book is ready to collect, a loan is due soon or a loan is overdue.

**For librarians**
- Circulation desk: check out by card number and barcode, and return by barcode alone. Late fines are worked out on return, and the copy goes straight to the next person in the hold queue.
- Catalogue editor with an ISBN lookup that fills in the title, authors, cover and description from Open Library.
- Upload a book's cover picture, and attach the book itself as a PDF, EPUB or text file (up to 50 MB) that signed-in members can download.
- Copy management with barcodes, shelf locations and statuses (available, damaged, lost, withdrawn).
- Member directory with search, borrowing history, fines, and suspend or reactivate.
- Fines: overdue fines per day with a per-loan cap, lost-item fees, manual charges, and payments or waivers with a note.
- Dashboard: totals, a 30-day chart of checkouts and returns, popular titles, genre mix and recent activity.
- CSV import and export of the catalogue, including each book's read-online link.
- Keyboard command palette (Ctrl+K or ⌘K), dark mode, and a layout that works on phones.

**For admins: the Admin portal**
- Overview: people, titles, free books, stored texts, readers, a 30-day chart of new accounts, the most-read books, and where uploaded files are kept.
- Users: search by role and status, change roles, suspend or reactivate, set a new password, delete.
- Books: select many books at once to move them to a genre, add a copy to each, or delete them; export the catalogue as CSV.
- Reviews: search and filter by rating, and remove reviews.
- Activity log: every action in the library, searchable and filterable.
- Free books: add any public-domain book by its Project Gutenberg number, and download book texts into the database in the background.
- Settings: lending rules, an announcement shown at the top of every page, and switches for sign-ups and online reading.

**Under the hood**
- A schedule on Neon runs every 15 minutes to send due-soon and overdue reminders and expire holds that weren't collected in time.
- Token-based sign-in, hashed passwords, and role checks on every endpoint. CSV exports are guarded against spreadsheet formula injection.
- Uploaded covers and book files go to Neon's object storage, or to an S3 bucket of your own when one is set (AWS S3, Cloudflare R2, MinIO or any S3-compatible store). Downloads use links that stop working after 15 minutes.
- Book texts are fetched from Project Gutenberg the first time someone opens a book, then stored compressed in the library's own database, so later reads don't depend on Project Gutenberg.
- Gentle animations throughout (page transitions, sections that fade in as you scroll, page turns in the reader), switched off for people who ask their device for reduced motion.
- 46 server tests, run against both an in-memory Postgres and a real one, and 43 website tests, run on every push by GitHub Actions.

## Tech stack

| Part | Built with |
| --- | --- |
| Server | TypeScript, [Hono](https://hono.dev), node-postgres, run as a [Neon Function](https://neon.com/docs) (Node.js 24) |
| Database | Neon Postgres |
| File storage | Neon object storage (S3-compatible) |
| Website | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, Recharts, hosted on GitHub Pages |
| Tests | Vitest, PGlite (Postgres in memory), Testing Library |

Everything runs on Neon: the database, the API, the file bucket and the 15-minute housekeeping schedule are all declared in `server/neon.ts`. The website is static and lives on GitHub Pages.

## Run it on your computer

You need **Node.js 22 or newer** and a Postgres database: a Neon branch, or Postgres on your computer.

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

Open http://localhost:5173. The dev server passes `/api` calls to the API on port 8080. Without a bucket set, uploaded files are kept in memory until the API stops.

To try the website alone, with sample data and no server, run `npx vite --mode demo` in `frontend`.

## Setting up the library

A new library has no accounts and no sample data, only the free books, each one an online edition that opens in the reader. The first time anyone opens the website it shows **Set up your library**: enter the library's name, your name, your email and a password (at least 8 characters). That becomes the admin account and you're signed in. The page then closes for good, and you add librarians from the Admin portal while members sign up themselves.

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

3. Deploy. This reads `neon.ts` and sets up the API function, the file bucket and the housekeeping schedule on the project's main branch. It prints the API's web address when it's done.

   ```bash
   neon deploy
   ```

   `neon deploy` also writes the branch's settings, such as `DATABASE_URL`, to `server/.env` on your computer. That file holds a password and is never committed.

4. Open the API's address with `/api/health` on the end. It answers `{"status":"UP"}`. The first request creates the tables and adds the free books, so it can take a few seconds.

5. Point the website at the API: in GitHub, open **Settings > Secrets and variables > Actions > Variables**, add a repository variable named `API_URL` with the API's address, then run the **Website** workflow. The Pages site becomes the real library.

6. Open the website and fill in **Set up your library** to create the admin account.

To ship a new version of the API later, run `neon deploy` in `server` again. `neon status` shows what is running.

### How the website and the demo are built

The `Website` workflow publishes the web app to the `gh-pages` branch on every push to `main`.

- **Real app:** when the repository variable `API_URL` is set, the workflow builds the real app with `VITE_API_URL` set to it. Everything (accounts, loans, book texts, uploads) then lives on Neon. The API allows the GitHub Pages address by default; set `CORS_ORIGINS` to allow other addresses.
- **Demo:** without `API_URL`, it builds the demo, where a stand-in for the API runs in the browser (`frontend/src/demo/`) over sample data kept in localStorage. The demo has no server to fetch book texts, so the workflow downloads them with `scripts/catalog/fetch-demo-texts.mjs` and ships them with the site as gzipped files. Build it yourself with `npm run build:demo`.

## Configuration

Neon sets `DATABASE_URL` and the bucket's keys for the function by itself. The rest is optional. Set a value in your shell or in `server/.env` before `neon deploy`, and `neon.ts` passes it to the function.

| Variable | Default | What it does |
| --- | --- | --- |
| `JWT_SECRET` | made by the server | Key that signs sign-in tokens. When unset, the server makes a random one and keeps it in the database. Changing it signs everyone out |
| `CORS_ORIGINS` | `https://dazedcoder1.github.io,http://localhost:5173` | Web addresses allowed to call the API, comma separated |
| `APP_TIME_ZONE` | `Asia/Kolkata` | Time zone for "due today" and the daily charts |
| `APP_JWT_TTL_HOURS` | `12` | How long a sign-in lasts |
| `APP_SEED_FREE_BOOKS` | `true` | Start an empty catalogue with the free Project Gutenberg books as online editions. Happens once |
| `S3_BUCKET` | empty | Use an S3 bucket of your own instead of Neon's, with `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and, for MinIO, `S3_PATH_STYLE=true` |
| `PORT` | `8080` | Port for `npm run dev` |

Lending rules, such as loan length and fines, are changed in the app under **Settings**, not in config files.

A database that the old Java server set up keeps working: the new server finds its tables and carries on from them.

## Tests

```bash
cd server && npm test          # sign-in, lending rules, fines, holds, CSV, files, reader, admin, and every answer the website reads
cd frontend && npm test        # components, pages and the API client
```

The server tests run on PGlite, a Postgres that runs in memory, so they need no database. To run them against a real Postgres as well, set `TEST_DATABASE_URL` to a user who may create databases; each test gets a database of its own.

## Free book catalogue

`server/catalog/gutenberg-books.json` holds about 10,000 public-domain books from [Project Gutenberg](https://www.gutenberg.org), picked by genre and download count from Project Gutenberg's own catalogue, leaving out books Project Gutenberg has no plain-text edition of so that every one opens in the reader. A new library adds them as online editions with no paper copies; a library that started with an earlier, smaller list gets just the new books on its next start, and books its staff removed stay removed. The demo site uses the same list, written compactly to `frontend/src/demo/free-books.json`. GitHub Pages sites can be 1 GB at most, so the demo ships the texts of the most downloaded books up to 800 MB; the other books show their details and open on Project Gutenberg in the demo, and every book opens in the reader in the full app, which fetches each text the first time someone reads it. Pictures come from each book's illustrated HTML edition: the reader finds each picture's place from the text printed around it, and the pictures themselves load from Project Gutenberg. To refresh it, run the **Refresh book catalogue** workflow, or follow the steps at the top of `scripts/catalog/fetch-gutenberg.mjs` and then run `node scripts/catalog/add-to-demo-seed.mjs`.

## API

The full REST reference is in [docs/API.md](docs/API.md).

## Project structure

```
server/                  The API, run as a Neon Function
  neon.ts                what Neon sets up: the function, the bucket, the schedule
  functions/api.ts       the function's entry point
  src/                   routes, lending rules, database schema, storage
  src/routes/            one file per area: books, lending, reading, admin, files…
  catalog/               the bundled free books
  test/                  API tests
frontend/                React web app
  src/api/               typed API client
  src/components/        layout, command palette, shared UI
  src/pages/             one file per screen
  src/demo/              in-browser API used by the demo site
docs/API.md              REST API reference
```

## What changed from version 1

Version 1 was a Java console program that kept books, members and issued books in text files. It covered adding books and members, issuing and returning books, and removing members, one menu at a time, for a single operator.

Version 2 is a rewrite:
- A web app for members and staff replaces the terminal menu.
- A real database with migrations replaces the text files.
- Version 2 first ran on Java and Spring Boot. It now runs entirely on Neon, with the API written in TypeScript.
- Accounts, roles and secure sign-in are new.
- Copies and barcodes, due dates, renewals, hold queues, fines, reviews, notifications and reports are all new.
- Automated tests and CI are new.

The old code was removed rather than kept next to the new app. It's still in the Git history.
