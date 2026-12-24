# IEEE INSAT SB Equipment Reservations

A standalone reservation and inventory application for the IEEE INSAT Student Branch. It has its own database, account roles, asset labels, reservation workflow, and deployment configuration. It does not read or migrate RAS Logistics data.

## Local setup

Requirements: Node.js 22 or newer and npm.

    npm install
    cp .env.example .env

Set BETTER_AUTH_SECRET in .env to a random value with at least 32 characters. The example points to a fresh SQLite-compatible local database at .local/reservations.db.

    npm run db:migrate
    npm run seed:inventory

Start the API and web app in separate terminals:

    npm run dev:api
    npm run dev

Open <http://127.0.0.1:5173/app>. Members sign in with their details and a 6-digit code sent by email. Without Brevo configured, local development prints the code in the API terminal. Members can also browse equipment and select several types and quantities before providing their details. Sending the code by email needs the Brevo variables in .env.

To create the initial Superadmin account and generate its password, set SUPERADMIN_EMAIL in .env, then run:

    npm run bootstrap:superadmin

The command prints a random password once. Use the Admin sign in tab with that email and password. It creates the account if absent, or resets the password and assigns the role if present. It refuses RAS database URLs and requires an explicit confirmation environment variable for remote databases.

## Product flows

- Members select equipment types and quantities, choose a pickup and return window, and follow their request. The + button stops at the available quantity; the stock count is never shown.
- Board accounts are emailed about each new request and each late loan. They approve, or decline with an optional reason, and the borrower is notified.
- At pickup the Board scans the borrower's reservation QR once and taps **Everything given**. At return they scan it again and tap **Everything returned**, or lower a quantity if something is missing. The loan stays open until everything is back.
- Units are assigned automatically, so asset codes on a loan are bookkeeping and may differ from the label on the physical item. Quantities are exact.
- Board accounts also manage the catalogue, labels, calendar and audit log.
- Superadmins manage account roles.
- The application uses USER, BOARD, and SUPERADMIN roles, Better Auth sessions, relational storage, immutable audit events, and an Africa/Tunis timezone.

## Quality gates

    npm run format:check
    npm run lint
    npm run typecheck
    npm run test
    npm run test:e2e
    npm run build

Browser tests create a fresh isolated database at .local/e2e.db; they do not use the configured development or remote database.

Deployment and operational requirements are in [docs/operations.md](docs/operations.md).

## Database changes

The numbered SQL files in `drizzle/` are the migration source of truth. They include SQLite collation, checks and triggers which the ORM does not generate. `src/worker/schema.ts` maps those tables for application queries.

Use `npm run db:generate -- descriptive_name` to create the next empty incremental SQL migration. Write and review its SQL, update the ORM mapping, then run `npm run db:migrate` and `npm run db:check`. Do not regenerate an initial schema, modify an already applied migration, or run Drizzle Kit against this migration history. Back up an existing database before applying new constraints; a migration failure rolls back that migration and requires inspecting existing data.

The review fixes and verification coverage are documented in [docs/review-fixes.md](docs/review-fixes.md).

Corrections and the status of the five P1 findings: [review record](docs/review-fixes.md). Apply migration 0006 before running the updated worker. Backup/restore and preflight instructions are in [operations](docs/operations.md); generated output rules are in [artifact policy](docs/generated-artifacts.md).
