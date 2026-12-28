# IEEE INSAT equipment reservations

Members of the IEEE INSAT student branch reserve projectors, cables and routers here, and the Board lends them out with a QR code instead of a paper list.

![The catalogue, with a drawing of each piece of equipment](docs/images/catalogue.webp)

## How a loan goes

```mermaid
flowchart LR
  a[Member picks<br>equipment and dates] --> b[Board approves]
  b --> c[Member shows a QR code]
  c --> d[Everything given]
  d --> e[Everything returned]
```

- **The member** chooses types and quantities, or a ready-made kit, and can ask to keep things longer. Reminders come by email and on the phone.
- **The Board** scans one code at pickup and one at return. If something is missing or damaged, it says so in the same step, with a photo.
- **Two people cannot reserve the same thing.** The app checks every overlapping booking, including late returns.
- Everything is written in an audit log that cannot be changed.
- The statistics show what is borrowed most and what runs out.

It works on phones, can be installed, and has a light and a dark theme.

## Run it

You need Node.js 22.

```bash
npm install
cp .env.example .env          # then set BETTER_AUTH_SECRET, see the comment in the file
mkdir -p .local
npm run db:migrate
npm run seed:inventory        # sample equipment
```

Then, in two terminals:

```bash
npm run dev:api
npm run dev
```

Open http://127.0.0.1:5173/app. Sign-in codes are printed in the first terminal, since no email service is set up.

To get into the Board's side, set `SUPERADMIN_EMAIL` in `.env` and run `npm run bootstrap:superadmin`. It prints a password once.

## Check a change

```bash
npm run format:check && npm run lint && npm run typecheck
npm run test
npm run test:e2e       # a real browser, with its own temporary database
npm run build:server
```

## Where things are

| Folder        | Content                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| `src/worker/` | the server: accounts, reservations, emails                                                                          |
| `src/`        | the pages                                                                                                           |
| `drizzle/`    | the changes of the database, in SQL and in order. Add one with `npm run db:generate -- name`, never edit an old one |
| `e2e/`        | browser tests                                                                                                       |
| `deploy/`     | Docker and Caddy files to host it yourself                                                                          |

More: [putting it online](docs/deployment.md), [daily operation](docs/operations.md), [security](docs/security.md), [design](docs/design-system.md).

Built with React, TypeScript, Hono, SQLite through libSQL, and Better Auth.
