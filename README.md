# Shelfwise: a modern library management system

Shelfwise runs a small library end to end. It has a searchable catalogue with covers and reviews, self-service accounts for members, a fast checkout and return desk for librarians, hold queues, automatic fines, reminders and a live dashboard.

It replaces the original console app, which kept data in plain text files and ran as a menu in the terminal, with a web app backed by a real database.

## Features

**For members**
- Browse and search the catalogue by title, author, ISBN or tag. Filter by genre, language, year and availability, and sort by newest, most popular or highest rated.
- Book pages show cover art, availability by copy, "more like this" suggestions, star ratings and reviews.
- Place holds on books that are out. You see your place in the queue and get a notification when the book is waiting for you.
- Renew loans yourself, unless someone is waiting for the book.
- "My account" shows your loans with due dates, holds, fines and your library card number.
- In-app notifications tell you when a book is ready to collect, a loan is due soon or a loan is overdue.

**For librarians**
- Circulation desk: check out by card number and barcode, and return by barcode alone. Late fines are worked out on return, and the copy goes straight to the next person in the hold queue.
- Catalogue editor with an ISBN lookup that fills in the title, authors, cover and description from Open Library.
- Copy management with barcodes, shelf locations and statuses (available, damaged, lost, withdrawn).
- Member directory with search, borrowing history, fines, and suspend or reactivate.
- Fines: overdue fines per day with a per-loan cap, lost-item fees, manual charges, and payments or waivers with a note.
- Dashboard: totals, a 30-day chart of checkouts and returns, popular titles, genre mix and recent activity.
- CSV import and export of the catalogue.
- Keyboard command palette (Ctrl+K or ⌘K), dark mode, and a layout that works on phones.

**For admins**
- Lending policy settings: loan length, renewals, loan limit, fine rate and cap, lost-item fee, hold pickup window, and the unpaid-fine amount that blocks borrowing.
- Staff accounts with roles (admin, librarian, member).

**Under the hood**
- Background jobs send due-soon and overdue reminders and expire holds that weren't collected in time.
- Token-based sign-in, hashed passwords, and role checks on every endpoint. CSV exports are guarded against spreadsheet formula injection.
- Interactive API docs at `/swagger-ui.html`.
- 29 backend tests and 24 frontend tests, run on every push by GitHub Actions.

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

Start the API. It uses a local H2 database in `backend/data` and fills it with demo data on the first run.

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

The sign-in page has buttons that fill these in. For a real library, set `APP_SEED_DEMO=false` and change the admin password.

## Configuration

Set these as environment variables.

| Variable | Default | What it does |
| --- | --- | --- |
| `DATABASE_URL` | H2 file in `./data` | JDBC URL, for example `jdbc:postgresql://localhost:5432/shelfwise` |
| `DATABASE_USERNAME` / `DATABASE_PASSWORD` | `sa` / empty | Database login |
| `APP_JWT_SECRET` | a dev-only value | Secret for signing sign-in tokens, 32 characters or more. **Always set this in production.** |
| `APP_JWT_TTL_HOURS` | `12` | How long a sign-in lasts |
| `APP_ADMIN_EMAIL` / `APP_ADMIN_PASSWORD` | `admin@library.local` / `admin123` | The first admin, created only when there are no users |
| `APP_SEED_DEMO` | `true` | Fill an empty database with demo books, members and loans |
| `APP_TIME_ZONE` | `Asia/Kolkata` | Time zone for "due today" and the daily charts |
| `APP_CORS_ORIGINS` | `http://localhost:5173` | Browser origins allowed to call the API when the web app is hosted elsewhere |
| `PORT` | `8080` | HTTP port |

To use PostgreSQL without Docker, create a `shelfwise` database and user, then run with `SPRING_PROFILES_ACTIVE=postgres` (or set `DATABASE_URL`). Flyway creates the tables on the first start.

Lending rules, such as loan length and fines, are changed in the app under **Settings**, not in config files.

## Tests

```bash
cd backend && ./mvnw test      # API, circulation rules, fines, holds, CSV, permissions
cd frontend && npm test        # components, pages and the API client
```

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
docs/API.md              REST API reference
Dockerfile, docker-compose.yml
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
