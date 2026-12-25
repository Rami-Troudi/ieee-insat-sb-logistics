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

Open <http://127.0.0.1:5173/app>. Anyone can create a borrower account with a name, email and phone number, confirmed by a 6-digit code sent by email; the same kind of code signs them in later. Board accounts are created only by a Superadmin. Without Brevo configured, local development prints the code in the API terminal. Members can also browse equipment and select several types and quantities before providing their details. Sending the code by email needs the Brevo variables in .env.

To create the initial Superadmin account and generate its password, set SUPERADMIN_EMAIL in .env, then run:

    npm run bootstrap:superadmin

The command prints a random password once. Use the **Board staff sign-in** link with that email and password. When email is configured, staff then type a code sent to their mailbox. It creates the account if absent, or resets the password and assigns the role if present. It refuses RAS database URLs and requires an explicit confirmation environment variable for remote databases.

## Product flows

- Members select equipment types and quantities, choose a pickup and return window, and follow their request. The + button stops at the available quantity; the stock count is never shown.
- Board accounts are emailed about each new request and each late loan. They approve, or decline with an optional reason, and the borrower is notified.
- At pickup the Board scans the borrower's reservation QR once and taps **Everything given**. At return they scan it again and tap **Everything returned**, or lower a quantity if something is missing. The loan stays open until everything is back.
- If something comes back damaged, the Board taps **Something is damaged** in the same step, chooses the unit, writes what is wrong and can add a photo. The unit is out of service until someone marks it repaired in the inventory.
- Borrowers can ask to keep equipment longer. The Board gives more time or refuses; both the request and the answer are checked against other bookings.
- The Board prepares ready-made kits, which borrowers add to their selection in one tap.
- Request cards show the Board how many loans that person had, and how many came back late or damaged. The statistics page shows what is borrowed most and what runs out.
- The site can be installed on a phone and can send phone notifications once its keys are configured.
- Units are assigned automatically, so asset codes on a loan are bookkeeping and may differ from the label on the physical item. Quantities are exact.
- Open pages stay up to date by themselves: a new request reaches the Board's queue, and an answer reaches the borrower, within about 20 seconds.
- Board accounts also manage the catalogue, labels, calendar and audit log.
- Superadmins manage account roles.
- The application uses USER, BOARD, and SUPERADMIN roles, signed sessions, relational storage, immutable audit events, and an Africa/Tunis timezone.

## Quality gates

    npm run format:check
    npm run lint
    npm run typecheck
    npm run test
    npm run test:e2e
    npm run build:server

Browser tests create a fresh isolated database at .local/e2e.db; they do not use the configured development or remote database. Set `E2E_SLOT` to a digit from 1 to 9 to run several spec files side by side, each with its own ports and database. Set `E2E_BUILT=1` after `npm run build:server` to test the finished build with its real security headers, as CI does.

- [Putting it online](docs/deployment.md)
- [Security and architecture](docs/security.md)
- [Vercel and daily operation](docs/operations.md)

## Database changes

The numbered SQL files in `drizzle/` are the migration source of truth. They include SQLite collation, checks and triggers which the ORM does not generate. `src/worker/schema.ts` maps those tables for application queries.

Use `npm run db:generate -- descriptive_name` to create the next empty incremental SQL migration. Write and review its SQL, update the ORM mapping, then run `npm run db:migrate` and `npm run db:check`. Do not regenerate an initial schema, modify an already applied migration, or run Drizzle Kit against this migration history. Back up an existing database before applying new constraints; a migration failure rolls back that migration and requires inspecting existing data.

The review fixes and verification coverage are documented in [docs/review-fixes.md](docs/review-fixes.md).

Corrections and the status of the five P1 findings: [review record](docs/review-fixes.md). Apply migration 0006 before running the updated worker. Backup/restore and preflight instructions are in [operations](docs/operations.md); generated output rules are in [artifact policy](docs/generated-artifacts.md).
