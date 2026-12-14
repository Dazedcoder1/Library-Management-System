# Shelfwise: a modern library management system

Shelfwise runs a small library end to end. It has a searchable catalogue with covers and reviews, self-service accounts for members, a fast checkout and return desk for librarians, hold queues, automatic fines, reminders and a live dashboard.

It replaces the original console app, which kept data in plain text files and ran as a menu in the terminal, with a web app backed by a real database.

**Website:** [dazedcoder1.github.io/Library-Management-System](https://dazedcoder1.github.io/Library-Management-System/). Until the server is running (see [Deploy](#deploy)), the website is a demo that runs in your browser with sample data. Once the repository variable `API_URL` points at the server, the same address becomes the real library, with real accounts kept on the server.

## Features

**For members**
- A Discover home page with a big search box, genre tiles, and shelves of popular, top-rated, new and per-genre books.
- About 1,000 public-domain books from Project Gutenberg across 24 genres. Members read the whole book right in the app with **Read now**, with no trip to another site.
- A reader built for long books: pages you turn with the arrow keys or a swipe, a chapter list, light, sepia and dark pages, serif or sans text in five sizes, and your place saved as you read.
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
- Background jobs send due-soon and overdue reminders and expire holds that weren't collected in time.
- Token-based sign-in, hashed passwords, and role checks on every endpoint. CSV exports are guarded against spreadsheet formula injection.
- Interactive API docs at `/swagger-ui.html`.
- Uploaded covers and book files go to an S3 bucket when one is set (AWS S3, Cloudflare R2, MinIO, Supabase Storage or any S3-compatible store), or to a folder on the server otherwise. Downloads use links that stop working after 15 minutes.
- Book texts are fetched from Project Gutenberg the first time someone opens a book, then stored compressed in the library's own database, so later reads don't depend on Project Gutenberg.
- Gentle animations throughout (page transitions, sections that fade in as you scroll, page turns in the reader), switched off for people who ask their device for reduced motion.
- 46 backend tests and 43 frontend tests, run on every push by GitHub Actions.

## Tech stack

| Part | Built with |
| --- | --- |
| Backend | Java 21, Spring Boot 3.5, Spring Security (JWT), Spring Data JPA, Flyway |
| Database | H2 for local use (no setup), PostgreSQL for production |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, Recharts |
| Tests | JUnit 5, MockMvc, Vitest, Testing Library |
| Delivery | One runnable jar, a Docker image, and Docker Compose with PostgreSQL |

## Quick start

You need **Java 21** and **Node.js 20 or newer**.

### Run for development

Start the API. It uses a local H2 database in `backend/data` and fills it with demo data on the first run (set `APP_SEED_DEMO=false` to start a real library instead).

```bash
cd backend
./mvnw spring-boot:run
```

In a second terminal, start the web app:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The dev server passes `/api` calls to the backend on port 8080.

### Run as a single app

Build the web app first, so that it gets bundled into the jar:

```bash
cd frontend && npm install && npm run build
cd ../backend && ./mvnw package
java -jar target/shelfwise-2.0.0.jar
```

Open http://localhost:8080.

### Run with Docker and PostgreSQL

```bash
docker compose up --build
```

Open http://localhost:8080. The data is kept in a Docker volume.

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Admin | admin@library.local | admin123 |
| Librarian | librarian@library.local | librarian123 |
| Member | member@library.local | member123 |

These exist only in a demo library (`APP_SEED_DEMO=true`, the default for local development), and the sign-in page has buttons that fill them in.

### Setting up a real library

With `APP_SEED_DEMO=false` the library starts with no accounts and no sample data, only the free books, each one an online edition that opens in the reader. The first time anyone opens the website it shows **Set up your library**: enter the library's name, your name, your email and a password (at least 8 characters). That becomes the admin account and you're signed in. The page then closes for good, and you add librarians from the Admin portal while members sign up themselves. To create the admin without the page, set `APP_ADMIN_EMAIL` and `APP_ADMIN_PASSWORD` before the first start.

## Deploy

### Website (GitHub Pages)

The `Website` workflow publishes the web app to the `gh-pages` branch on every push to `main`.

- **Real app:** when the repository variable `API_URL` is set (Settings > Secrets and variables > Actions > Variables), for example to `https://shelfwise.onrender.com`, the workflow builds the real app with `VITE_API_URL` set to it. Everything (accounts, loans, book texts) then lives on that server. The server must allow the website's address in `APP_CORS_ORIGINS`, which `render.yaml` already does for `https://dazedcoder1.github.io`.
- **Demo:** without `API_URL`, it builds the demo, where a stand-in for the API runs in the browser (`frontend/src/demo/`) over sample data kept in localStorage. The demo has no server to fetch book texts, so the workflow downloads them with `scripts/catalog/fetch-demo-texts.mjs` and ships them with the site as gzipped files. Build it yourself with `npm run build:demo`.

The server also serves the same website at its own address, so the Pages site is optional.

### Full app (Render and Neon)

The server runs on [Render](https://render.com)'s free plan and keeps its data in a free [Neon](https://neon.tech) PostgreSQL database. `render.yaml` sets up the server.

1. In Neon, create a project. On its dashboard, press **Connect** and copy the connection string. Turn off **Connection pooling** first, so the address has no `-pooler` in it; the app updates its tables on start and needs a direct connection for that.
2. In Render, choose **New > Blueprint** and pick this repository. Render reads `render.yaml`.
3. Paste the Neon connection string into `DATABASE_URL`, then apply.
4. Open the address Render gives the app and fill in **Set up your library** to create the admin account and password.
5. To have the GitHub Pages website use this server, add the repository variable `API_URL` with that address and run the `Website` workflow.

Render builds the Docker image and gives the app its own address. Render's free disk is wiped whenever the app restarts, so to keep uploaded covers and book files, also fill in the `S3_` settings below with a bucket of your own (for example on AWS, or Cloudflare R2, which has a free tier). The app creates its tables in Neon on the first start. A free Render web service sleeps when nobody uses it, so the first visit after a break takes about a minute, and a free Neon database also pauses when idle and wakes on the next visit.

## Configuration

Set these as environment variables.

| Variable | Default | What it does |
| --- | --- | --- |
| `DATABASE_URL` | H2 file in `./data` | JDBC URL, for example `jdbc:postgresql://localhost:5432/shelfwise`, or a connection string as Neon shows it (`postgresql://user:password@host/db?sslmode=require`), which also sets the login |
| `DATABASE_USERNAME` / `DATABASE_PASSWORD` | `sa` / empty | Database login |
| `APP_JWT_SECRET` | a dev-only value | Secret for signing sign-in tokens, 32 characters or more. **Always set this in production.** |
| `APP_JWT_TTL_HOURS` | `12` | How long a sign-in lasts |
| `APP_ADMIN_EMAIL` / `APP_ADMIN_PASSWORD` | `admin@library.local` / empty | The first admin, created on start only when there are no users and a password is set. Leave the password empty to create the admin on the setup page instead (a demo library uses `admin123`) |
| `APP_SEED_DEMO` | `true` | Fill an empty database with demo books, members and loans. Set to `false` for a real library |
| `APP_SEED_FREE_BOOKS` | `true` | In a real library, start an empty catalogue with the free Project Gutenberg books as online editions |
| `APP_TIME_ZONE` | `Asia/Kolkata` | Time zone for "due today" and the daily charts |
| `APP_CORS_ORIGINS` | `http://localhost:5173` | Browser origins allowed to call the API when the web app is hosted elsewhere |
| `PORT` | `8080` | HTTP port |
| `S3_BUCKET` | empty | Bucket for uploaded covers and book files. When empty, files go to `APP_FILES_DIR` |
| `S3_REGION` | `us-east-1` | The bucket's region (`auto` for Cloudflare R2) |
| `S3_ENDPOINT` | empty | Address of an S3-compatible store, such as `https://<account>.r2.cloudflarestorage.com`. Leave empty for AWS |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | empty | Keys that can read, write and delete in the bucket. When empty on AWS, the usual AWS credentials (environment or instance role) are used |
| `S3_PATH_STYLE` | `false` | Set to `true` for MinIO and other stores that need `host/bucket` addresses |
| `APP_FILES_DIR` | `./data/files` | Folder for uploaded files when no bucket is set |

To use PostgreSQL without Docker, create a `shelfwise` database and user, then run with `SPRING_PROFILES_ACTIVE=postgres` (or set `DATABASE_URL`). Flyway creates the tables on the first start.

Lending rules, such as loan length and fines, are changed in the app under **Settings**, not in config files.

## Tests

```bash
cd backend && ./mvnw test      # API, circulation rules, fines, holds, CSV, permissions
cd frontend && npm test        # components, pages and the API client
```

## Free book catalogue

`backend/src/main/resources/catalog/gutenberg-books.json` holds about 1,000 public-domain books from [Project Gutenberg](https://www.gutenberg.org), picked by genre and download count from Project Gutenberg's own catalogue, leaving out books Project Gutenberg has no plain-text edition of so that every one opens in the reader. A real library adds them as online editions with no paper copies; the demo seeder adds them with 1 to 3 copies each, and the demo site uses the same list. To refresh it, run the **Refresh book catalogue** workflow, or follow the steps at the top of `scripts/catalog/fetch-gutenberg.mjs` and then run `node scripts/catalog/add-to-demo-seed.mjs` (Node 20 or later).

## API

The full REST reference is in [docs/API.md](docs/API.md). With the app running, interactive docs are at http://localhost:8080/swagger-ui.html.

## Project structure

```
backend/                 Spring Boot API
  src/main/java/com/shelfwise/
    config/              app settings, demo data, serving the web app
    domain/              entities: books, copies, loans, holds, fines, reviews…
    repository/          database access
    security/            sign-in tokens and access rules
    service/             lending rules, fines, holds, dashboard, CSV
    web/                 REST controllers and request/response types
  src/main/resources/db/migration/   database schema (Flyway)
  src/test/              integration and unit tests
frontend/                React web app
  src/api/               typed API client
  src/components/        layout, command palette, shared UI
  src/pages/             one file per screen
  src/demo/              in-browser API used by the demo site
docs/API.md              REST API reference
Dockerfile, docker-compose.yml, render.yaml
```

## What changed from version 1

Version 1 was a Java console program that kept books, members and issued books in text files. It covered adding books and members, issuing and returning books, and removing members, one menu at a time, for a single operator.

Version 2 is a rewrite:
- A web app for members and staff replaces the terminal menu.
- A real database with migrations replaces the text files.
- Accounts, roles and secure sign-in are new.
- Copies and barcodes, due dates, renewals, hold queues, fines, reviews, notifications and reports are all new.
- Automated tests and CI are new.

The old code was removed rather than kept next to the new app. It's still in the Git history.
