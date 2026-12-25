# Putting the platform online

There are two ways. Both run the same code.

|                 | One server of our own (Docker)                    | Vercel + Turso                                     |
| --------------- | ------------------------------------------------- | -------------------------------------------------- |
| Good for        | The branch today: one machine, no monthly service | No machine to look after, or many copies at once   |
| Database        | A file on the server                              | Turso, a hosted version of the same database       |
| HTTPS           | Caddy gets and renews the certificate             | Vercel                                             |
| Every minute    | Built in                                          | Vercel cron (needs a plan that allows each minute) |
| Backups         | Built in, daily, 14 kept                          | Turso's own controls                               |
| Settings are in | `deploy/production.env` on the server             | The Vercel project                                 |

For Vercel, follow [operations](operations.md). The rest of this page is about our own server.

## What you need

- A Linux server with Docker, 1 GB of memory, and only ports 22, 80 and 443 open.
- A domain name whose DNS record points to the server.
- A Brevo account with a verified sender. **Nobody can sign in without email.** The free plan sends 300 emails a day, and codes, alerts and reminders all count.

## First installation

```sh
git clone <this repository> sb-logistics && cd sb-logistics
cp deploy/production.env.example deploy/production.env
chmod 600 deploy/production.env
nano deploy/production.env            # fill in every value

alias sb='docker compose --env-file deploy/production.env -f deploy/compose.yaml'
sb up -d --build
sb ps                                 # app must say "healthy"
```

Create the administrator. The password is shown once:

```sh
sb exec -e SUPERADMIN_EMAIL=someone@example.org -e SUPERADMIN_NAME='First Last' app \
  node scripts/bootstrap-superadmin.mjs
```

Then open the site, sign in as staff, and create the Board's accounts under **Accounts**.

Check before telling people: sign in as a borrower and as staff, send a request, approve it, scan at pickup and at return with a phone, and see that the emails arrive.

## New version

```sh
git pull && sb up -d --build
```

Database changes are applied before the new version starts. If one fails, it is undone and the server does not start: read `sb logs app`.

## Backups

A copy is made every day in `/data/backups`, on the same server. **Copy it somewhere else too**, or a lost server means lost data:

```sh
sb cp app:/data/backups ./backups
```

The copies contain names, phone numbers and password hashes. Store them encrypted, for few people.

To go back to a copy:

```sh
sb stop app
sb run --rm app sh -c 'cd /data && mv reservations.db replaced.db && rm -f reservations.db-wal reservations.db-shm && cp backups/reservations-YYYY-MM-DD.db reservations.db'
sb up -d
```

Practise this once before you need it.

## Watching it

- `https://<domain>/api/health` answers `{"status":"ok"}` when the site and its database work. Point a free uptime monitor at it.
- `sb logs app` shows failures. It never contains codes, cookies or request contents.

## When it grows

One server with a database file is far above what the branch needs; see the measurements in [security and architecture](security.md). If one machine is no longer enough, move the database to Turso (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`) and run several copies of the app. Sign-in limits are already counted in the database, so they hold across copies.
