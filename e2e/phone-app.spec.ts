import { test, expect } from "@playwright/test";
import { ORIGIN } from "./environment";

// The default headless shell always refuses notifications; the full browser does not.
test.use({ channel: "chromium", serviceWorkers: "allow", viewport: { width: 390, height: 844 } });

test("shows a pushed message, and an offline page that stores no account data", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["notifications"], { origin: ORIGIN });
  const devtools = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) =>
    devtools.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      if (registrations[0]) resolve(registrations[0].registrationId);
    })
  );
  await devtools.send("ServiceWorker.enable");
  await page.goto("/app/equipment");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await devtools.send("ServiceWorker.deliverPushMessage", {
    origin: ORIGIN,
    registrationId: await registered,
    data: JSON.stringify({ id: "n1", title: "You have more time", body: "Until Friday", url: "/" }),
  });
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready;
        return (await registration.getNotifications()).map(({ title, body }) => [title, body]);
      })
    )
    .toEqual([["You have more time", "Until Friday"]]);

  await context.setOffline(true);
  await page.goto("/app/reservations");
  await expect(page.getByRole("heading", { name: "No connection" })).toBeVisible();
  const stored = await page.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
    return requests.flat().map((request) => new URL(request.url).pathname);
  });
  expect(stored).toEqual(["/offline.html"]);
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByText("Sign in to view your reservations").first()).toBeVisible();
});
