# Lending Improvements Implementation Plan

> **For agentic workers:** implement task by task with superpowers:executing-plans. Tick a step only once its check passes.

**Goal:** Seven improvements to the lending flow: bookings after a current loan, condition at return, asking for more time, ready-made kits, an installable app with phone notifications, borrower history for the Board, and statistics.

**Architecture:** One backend module per feature (rules and SQL) with a small route file beside it. `domain.ts` keeps the reservation core and exports the shared helpers. The frontend gets one component or page per feature, and pages load on demand. Each feature that stores data has its own migration.

**Tech stack:** unchanged (React 19, Tailwind, Hono, libSQL, Vitest, Playwright), plus `web-push` for phone notifications.

## Global constraints

- **One scan for the whole loan.** The Board never scans item by item. Unit labels appear only when reporting damage.
- **Borrowers never see stock numbers**, only "available" or "not available".
- **Phone first:** 44 px touch targets, no sideways scrolling at 320 px, dark and light themes.
- Every rule is enforced on the server, inside a write transaction. The interface only explains it.
- Times are shown in Africa/Tunis. Stored values are milliseconds.
- Borrower history and damage photos are visible to the Board only.
- Applied migrations are never edited. New ones start at `0007`.

## Architecture

```text
Phone / browser                     API (Hono)                        Database
-----------------------------       ----------------------------      ----------------------
Catalogue + KitShelf ---------->    routes/kits.ts  -> kits.ts         kits, kit_items
My Reservations
  ExtensionDialog ------------->    routes/extensions.ts               extension_requests
                                      -> extensions.ts
Scan / Queue
  HandoverPanel + DamageForm -->    index.ts -> domain.ts              damage_reports,
                                      -> damage.ts                     damage_photos
Queue cards, Statistics page -->    routes/insights.ts                 (reads existing loans)
                                      -> insights.ts
PhoneAppCard + public/sw.js --->    routes/push.ts  -> push.ts         push_subscriptions,
                                                                       notification_pushes
                     every minute:  runReservationMaintenance() sends queued emails and pushes
```

`notify()` in `domain.ts` stays the only place that creates a notification. It writes the inbox entry and queues the email and the push in the same transaction, so a message is never sent for a change that was rolled back.

## Decisions

| Topic                                | Decision                                                                  | Why                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Item currently out, booked for later | Free again from its due time                                              | It is what the borrower promised                                                 |
| Item already late                    | Blocked for as long as it has been late, and at least 24 hours            | One hour late should not block next month; three months late probably means lost |
| Damaged unit                         | Goes to "Out of service" immediately; the return is never refused         | The unit is physically back, whatever later bookings say                         |
| Damage photo                         | Reduced on the phone to a JPEG of at most 500 KB, stored in its own table | No extra storage service to configure                                            |
| More time                            | Borrower asks, Board answers; both steps check other bookings             | The Board keeps control                                                          |
| Late, in the history                 | More than 30 minutes after the due time                                   | Same tolerance as pickup                                                         |
| History                              | Follows the person who made the request, also for chapter loans           | That person is responsible for the loan                                          |
| Kits                                 | Fill the selection with ordinary items                                    | Approval, handover and stock need no special case                                |
| Push                                 | Same important messages as email; off until keys are configured           | No noise, and nothing breaks without setup                                       |

## Review focus

1. A unit due back at 14:00 is bookable from 14:00, and still refused for 13:59.
2. A return with damage retried after a lost connection must not create two reports.
3. An extension approved after someone else booked the item must be refused.
4. A kit containing a disabled equipment type must not be selectable.
5. Signing out on a shared phone must stop that phone from receiving the previous person's notifications.

---

### Task 1: Bookings after a current loan

**Files:** `src/worker/domain.ts` (`availableQuantity`), test `src/test/lending.test.ts`

**Produces:** `unitsHeldUntil(returnAt: number, now?: number): number`

- [x] Tests: borrowed unit due at T is available for `[T, T+1h]` and not for `[T-1min, T+1h]`; one hour late blocks tomorrow morning but not in 3 days; 10 days late blocks in 9 days but not in 11.
- [x] `unitsHeldUntil` returns `returnAt` when in the future, else `now + max(24 h, now - returnAt)`. `availableQuantity` holds borrowed units until that time. `assertCanReduceCapacity` keeps treating late units as missing.

### Task 2: Ask for more time

**Files:** `drizzle/0007_loan_extensions.sql`, `src/worker/extensions.ts`, `src/worker/routes/extensions.ts`, `src/components/ExtensionDialog.tsx`, `src/components/ExtensionAnswer.tsx`, `App.tsx`, `ReservationProgress.tsx`, `notification-delivery.ts`

**Produces:** `requestExtension(env, actor, reservationId, returnAt)`, `answerExtension(env, actor, reservationId, approve, reason?)`, `ReservationDTO.extension: { status: "PENDING" | "APPROVED" | "DECLINED"; returnAt: string; reason: string | null } | null`

- Routes: `POST /api/v1/reservations/:id/extension {returnAt}`, `POST /api/v1/board/reservations/:id/extension {approve, reason?}`
- [x] Tests: only the owner of a borrowed loan may ask; one waiting request per loan; refused when another approved booking needs the item; checked again on approval; approval moves the due time; full return closes a waiting request; the waiting count includes it.
- [x] Borrower button "Ask for more time"; the queue shows "Wants to keep it until …" with "No extra time" and "Give more time", under Pending.

### Task 3: Condition at return

**Files:** `drizzle/0008_damage_reports.sql`, `src/worker/damage.ts`, `domain.ts` (`recordHandover`), `index.ts`, `src/components/DamageForm.tsx`, `src/components/AssetDamage.tsx`, `src/lib/photo.ts`, `HandoverPanel.tsx`, inventory in `App.tsx`

**Produces:** `recordHandover(..., damage?: { assetIds: string[]; note: string; photo?: string })`, `GET /api/v1/board/damage/:id/photo`, inventory `asset.damage: { id, note, hasPhoto, reportedAt, borrowerName } | null`

- [x] Tests: damaged unit goes out of service, the others return to stock; a unit outside this loan is refused; an oversized or non-JPEG photo is refused; the photo is Board-only; a repeated call adds no second report; marking the unit available closes the report.
- [x] Handover panel: "Something is damaged" opens unit chips, a note and an optional photo.

### Task 4: Ready-made kits

**Files:** `drizzle/0009_kits.sql`, `src/worker/kits.ts`, `src/worker/routes/kits.ts`, `src/components/KitShelf.tsx`, `src/pages/BoardKits.tsx`, navigation

**Produces:** `GET /api/v1/kits?pickupAt&returnAt`, `GET|POST /api/v1/board/kits`, `PUT|DELETE /api/v1/board/kits/:id`

- [x] Tests: availability needs every item in its quantity; disabled equipment makes the kit unavailable; borrowers cannot edit; duplicate names and items refused.
- [x] Catalogue shelf above the items; one tap raises the selection to at least the kit's quantities, so a second tap adds nothing.

### Task 5: Borrower history and statistics

**Files:** `src/worker/insights.ts`, `src/worker/routes/insights.ts`, `src/pages/BoardStatistics.tsx`, queue cards in `App.tsx`

**Produces:** `borrowerHistories(env, userIds): Map<string, { loans, late, damaged }>`, `GET /api/v1/board/statistics?days=30|90|365`

- [x] Tests: late uses the 30-minute tolerance; history is absent from borrower responses; time with nothing left is computed from real pickups and returns.
- [x] Queue card line such as "8 loans · 1 late"; statistics page with a period switch, most borrowed items and "nothing left" time.

### Task 6: Installable app and phone notifications

**Files:** `drizzle/0010_push.sql`, `src/worker/push.ts`, `src/worker/routes/push.ts`, `public/sw.js`, `public/manifest.webmanifest`, `public/offline.html`, `public/icons/*`, `src/lib/phone-app.ts`, `src/components/PhoneAppCard.tsx`, `scripts/generate-push-keys.mjs`

**Produces:** `GET /api/v1/push/key`, `POST|DELETE /api/v1/push/subscription`, `deliverPushNotifications(env, now)`

- Environment: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`
- [x] Tests: only known push services are accepted; no queue entry without a subscription; an expired subscription is deleted; disabled accounts receive nothing; one phone belongs to its latest signed-in user.
- [x] The service worker caches only the offline page, never API data. Signing out unsubscribes the phone.

### Task 7: Verification and documentation

- [x] Browser tests: extension, damage and kit flows on a 390 px screen.
- [x] Visual review at 320, 375 and 1366 px in both themes.
- [x] Update `docs/operations.md`, `.env.example` and `README.md`; run format, lint, types, unit, browser tests and build.
