# Security and architecture

## How it is built

```text
phone / computer
   │ HTTPS
Caddy or Vercel          certificate, real address of the visitor
   │
src/worker/server.ts     (or serverless.ts on Vercel)
   │
src/worker/index.ts      headers → flood guard → same site → body size → role → route
   │
src/worker/routes/*      one file per area: reads the request, checks its shape
   │
src/worker/domain.ts …   the rules: stock, loans, notifications, audit
   │
libSQL                   constraints and triggers as the last line of defence
```

The pages are one file each in `src/pages`. Borrowers never download the Board's pages, and hiding a page is never the protection: the server checks every request.

## What protects what

| Attack                                         | Protection                                                                                                                                                                             |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guessing a staff password                      | Password, then a code sent to the account's mailbox. Limits per address and per account. Easy passwords are refused.                                                                   |
| Locking a Board member out by failing for them | A browser where they signed in before has its own allowance.                                                                                                                           |
| Guessing a sign-in code                        | Five tries per code, 10 minutes, few codes per day for each email.                                                                                                                     |
| Finding out who has an account                 | The same answer for every email.                                                                                                                                                       |
| Faking an address to escape the limits         | The address comes from Caddy or Vercel. What the visitor writes is ignored.                                                                                                            |
| Stealing a session                             | Random, signed cookies that scripts cannot read, only over HTTPS. Staff sign in again after 7 days, borrowers after 30. Role change, new password or disabled account ends it at once. |
| Acting through another website                 | Every change must come from our own address.                                                                                                                                           |
| Injected scripts                               | React escapes text, and the browser is told to run only our own files. Nothing is loaded from other companies.                                                                         |
| SQL injection                                  | Values are always sent apart from the SQL.                                                                                                                                             |
| Reading someone else's loan                    | Ownership is checked in the server for every reservation.                                                                                                                              |
| Filling the Board's queue or mailbox           | 5 waiting requests per person, 20 per day.                                                                                                                                             |
| Flooding                                       | Refused from memory before the database is touched. Slow connections are closed.                                                                                                       |
| Changing the history                           | The database itself refuses to change or delete audit rows.                                                                                                                            |
| Weak settings on the server                    | The server refuses to start with a placeholder or weak secret, and is strict unless development is asked for by name.                                                                  |
| Breaking out of the program                    | The container has no administrator rights and a read-only disk.                                                                                                                        |
| Vulnerable packages                            | CI fails on a known serious vulnerability.                                                                                                                                             |

`src/test/security.test.ts` tries these attacks. It reads the list of addresses from the app itself, so **a new address is tested automatically**; one that is open to guests must be added to the list in that file on purpose.

## Limits you should know

- Someone who controls a mailbox can sign in as its owner. Staff should protect their email with two-step sign-in.
- Emailed codes depend on Brevo. If it is down or the daily allowance is used up, people who are already signed in can continue, but nobody new can sign in. For an emergency, `STAFF_SIGN_IN_CODE=off` lets staff in with the password only. Turn it back on afterwards.
- Somebody can ask for codes for another person's email until that email's limit is reached. The person then waits up to 15 minutes, or until the next day after 20 codes.
- A large attack from many machines has to be stopped before the server, for example with Cloudflare.
- Whoever has the server or a backup has the data. Give access to few people, with SSH keys instead of passwords.

## If something goes wrong

1. Disable the account under **Accounts**. This ends its sessions at once.
2. Look at the **Activity log**. Every staff sign-in and every change is there.
3. If a secret may be known, replace `BETTER_AUTH_SECRET` and restart. Everybody has to sign in again.

## Speed

Measured on one laptop with 47 kinds of equipment, 2,000 reservations and 20 requests at a time, before and after the December 2026 rework:

| Request                          | Before         | After        |
| -------------------------------- | -------------- | ------------ |
| Catalogue                        | 11/s, 1,711 ms | 358/s, 48 ms |
| Who is signed in                 | 48/s, 374 ms   | 454/s, 40 ms |
| Board queue                      | 31/s, 310 ms   | 99/s, 98 ms  |
| New requests and catalogue mixed | 14/s, 1,323 ms | 75/s, 273 ms |

- Stock is remembered for up to 5 seconds and forgotten as soon as something changes, so the catalogue does not recount it for every visitor.
- A page seen before opens with its last content while the new one arrives. This stays in memory only.
- Writes wait for each other in order instead of failing when they arrive together.
- Files with a fingerprint in their name are kept by the browser for good. Fonts come from our own site.
