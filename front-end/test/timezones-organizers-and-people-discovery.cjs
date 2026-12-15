const assert = require("node:assert/strict");
const { mkdir, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { startBrowserServer } = require("./browser-server.cjs");

const repo = path.resolve(process.env.DOIN_REPO_DIR ?? path.join(__dirname, "../.."));
const clientDirectory = process.env.DOIN_CLIENT_DIR ?? path.join(repo, "front-end/dist");
const output = process.env.DOIN_BROWSER_OUTPUT_DIR ?? "/tmp/doin-timezones-organizers-and-people-browser";
const schedule = { date: "2054-12-08", startTime: "09:15", endTime: "10:45" };
let origin;
let requestHeaders;
let signInAs;

const role = (page, type, name) => page.getByRole(type, { name, exact: true });
const button = (page, name) => role(page, "button", name);
const heading = (page, name) => role(page, "heading", name);
const results = (page) => role(page, "region", "People results");
const person = (scope, name) => role(scope, "link", `View ${name}'s profile`);
const zone = (page) => role(page, "combobox", "Time zone");
const zoneOptions = (page) => role(page, "listbox", "Time zones").getByRole("option");
const selectedZone = (page) => page.locator('input[name="timezone"]');
const activeNav = (page) => page.locator(".navbar [aria-current=page]");

async function api(request, method, url, status, userId, data) {
  const response = await request.fetch(origin + "/api" + url, {
    method, data, headers: await requestHeaders(userId),
  });
  assert.equal(response.status(), status, await response.text());
  return status === 204 ? null : response.json();
}

async function action(page, method, url, status, trigger) {
  const [response] = await Promise.all([
    page.waitForResponse((result) => new URL(result.url()).pathname === "/api" + url
      && result.request().method() === method),
    trigger(),
  ]);
  assert.equal(response.status(), status, await response.text());
  return response;
}

async function visit(page, route, title) {
  await page.goto(origin + route);
  await heading(page, title).waitFor();
}

async function search(page, value) {
  await page.getByRole("searchbox").fill(value);
  await results(page).getByRole("status").getByText("No people found.", { exact: true }).waitFor();
}

async function setUpPage(browser, errors, userId, timezoneId, zoneOverride) {
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, locale: "en-US", timezoneId,
  });
  await signInAs(context, userId);
  await context.route("https://picsum.photos/**", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  page.on("pageerror", (error) => {
  errors.push(error.message);
  console.log("PAGE ERROR:", error.stack);
});


  

  await page.addInitScript(({ appOrigin, zoneOverride }) => {
    if (location.origin !== appOrigin) return;
    if (zoneOverride) {
      const resolve = Intl.DateTimeFormat.prototype.resolvedOptions;
      Intl.DateTimeFormat.prototype.resolvedOptions = function () {
        return { ...resolve.call(this), timeZone: zoneOverride };
      };
    }
  }, { appOrigin: origin, zoneOverride });
  return page;
}

async function createDraft(page, title) {
  await visit(page, "/create-event", "Create an Event");
  for (const [field, value] of Object.entries({
    title, description: "Verify local time.", location: "Test studio", capacity: "8",
    date: schedule.date, start: schedule.startTime, end: schedule.endTime,
  })) {
    await page.locator("#event-" + field).fill(value);
  }
  await page.locator("#event-category").selectOption("Art");
}

function verifySchedule(event, timeZone) {
  assert.deepEqual([event.timezone, event.date, event.startTime, event.endTime],
    [timeZone, schedule.date, schedule.startTime, schedule.endTime]);
}

function foreground(page) {
  return page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function main() {
  await mkdir(output, { recursive: true });
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
  const testServer = await startBrowserServer(repo, clientDirectory);
  ({ origin, requestHeaders } = testServer);
  signInAs = testServer.signInAs;
  const errors = [];
  const scenarios = [];
  const screenshots = [];
  let browser;
  try {
    browser = await chromium.launch();
    const owner = await setUpPage(browser, errors, "user-alex", "Asia/Kathmandu");
    const peer = await setUpPage(browser, errors, "user-taylor", "America/New_York");

    async function check(label, verify) {
      await verify();
      scenarios.push(label);
      console.log("PASS " + label);
    }

    async function capture(page, name) {
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
      });
      const { width, height } = page.viewportSize();
      const file = `${name}-${width}.png`;
      await page.screenshot({ path: path.join(output, file), scale: "css" });
      screenshots.push({ file, width, height, route: new URL(page.url()).pathname });
    }

    let geographicCount;
    await check("Create and Edit list all catalog geographical zones, including fractional offsets", async () => {
      const catalog = await api(owner.request, "GET", "/events/timezones", 200);
      const geographic = Object.entries(catalog.zones).filter(([, countries]) => countries.length > 0);
      geographicCount = geographic.length;
      assert.deepEqual([...new Set(geographic.map(([id]) => id.split("/")[0]))].sort(),
        ["Africa", "America", "Antarctica", "Asia", "Atlantic", "Australia", "Europe", "Indian", "Pacific"]);
      for (const [timeZone, expected] of [
        ["Asia/Kathmandu", "GMT+05:45"], ["Australia/Eucla", "GMT+08:45"],
        ["Pacific/Chatham", "GMT+13:45"], ["America/St_Johns", "GMT-03:30"],
      ]) {
        const formatter = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
        const offset = formatter.formatToParts(new Date("2054-12-08T12:00:00Z"))
          .find((part) => part.type === "timeZoneName");
        assert.equal(offset.value, expected);
      }
      await visit(owner, "/create-event", "Create an Event");
      await owner.waitForFunction(() => document.querySelector('input[name="timezone"]').value === "Asia/Kathmandu");
      await zone(owner).click();
      const options = zoneOptions(owner);
      assert.equal(await options.count(), geographicCount);
      for (const term of ["GMT-8", "Etc/GMT+1", "UTC"]) {
        await zone(owner).fill(term);
        await owner.getByText("No matching time zones. Try a city or country.").waitFor();
        assert.equal(await options.count(), 0);
      }
      for (const [query, label] of [
        ["Kathmandu", /^Kathmandu, Nepal/],
        ["Australia/Eucla", /^Eucla, Australia/],
        ["Chatham", /^Chatham, New Zealand/],
        ["St_Johns", /^St Johns, Canada/],
        ["France", /^Paris, France/],
        ["Türkiye", /^Istanbul, Türkiye/],
        ["Turkey", /^Istanbul, Türkiye/],
      ]) {
        await zone(owner).fill(query);
        await owner.getByRole("option", { name: label }).waitFor();
      }
      await zone(owner).fill("Nepal");
      await zone(owner).press("ArrowDown");
      assert(await zone(owner).getAttribute("aria-activedescendant"));
      await capture(owner, "timezone-geographical");
      await owner.setViewportSize({ width: 320, height: 852 });
      await capture(owner, "timezone-geographical");
      await owner.setViewportSize({ width: 393, height: 852 });
      await zone(owner).press("Enter");
      assert.equal(await selectedZone(owner).inputValue(), "Asia/Kathmandu");
      await visit(owner, "/events/event-1/edit", "Edit Event");
      await zone(owner).click();
      assert.equal(await zoneOptions(owner).count(), geographicCount);
    });

    await check("UTC and fixed-offset devices keep their current zone without putting it in the list", async () => {
      for (const [deviceId, label] of [["UTC", "Device: UTC"], ["Etc/GMT-8", "Device: GMT+08:00"]]) {
        const page = await setUpPage(browser, errors, "user-alex", deviceId);
        try {
          const title = "Device zone " + deviceId;
          await createDraft(page, title);
          await page.waitForFunction((label) => document.querySelector("#event-timezone").value === label, label);
          await zone(page).click();
          assert.equal(await zoneOptions(page).count(), geographicCount);
          await zone(page).press("Escape");
          assert.equal(await zone(page).inputValue(), label);
          assert.equal(await selectedZone(page).inputValue(), deviceId);
          if (deviceId === "UTC") await capture(page, "timezone-device-utc");
          const created = await action(page, "POST", "/events", 201, () => button(page, "Create Event").click());
          verifySchedule(await created.json(), deviceId);
        } finally {
          await page.context().close();
        }
      }
    });

    await check("An unsupported device identifier prompts for an explicit geographical zone", async () => {
      const page = await setUpPage(browser, errors, "user-alex", "UTC", "+05:30");
      try {
        await createDraft(page, "Unsupported device zone");
        await button(page, "Create Event").click();
        await page.getByText("Choose an event time zone.", { exact: true }).waitFor();
        assert.equal(await selectedZone(page).inputValue(), "");
        assert.equal((await api(page.request, "GET", "/events?search=Unsupported+device+zone", 200)).length, 0);
        await zone(page).fill("Asia/Kolkata");
        await zone(page).press("ArrowDown");
        await zone(page).press("Enter");
        const response = await action(page, "POST", "/events", 201, () => button(page, "Create Event").click());
        verifySchedule(await response.json(), "Asia/Kolkata");
      } finally {
        await page.context().close();
      }
    });

    await check("Legacy time zones survive an unrelated edit and a deliberate replacement preserves wall-clock values", async () => {
      for (const [input, canonical] of [["GMT", "Etc/GMT"], ["UTC", "UTC"], ["Etc/GMT-8", "Etc/GMT-8"]]) {
        const title = "Legacy event " + input;
        const event = await api(owner.request, "POST", "/events", 201, "user-alex", {
          ...schedule, title, description: "Legacy fixture", location: "Test studio",
          category: "Art", capacity: 8, timezone: input,
        });
        verifySchedule(event, canonical);
        // Reproduce a record saved before the canonical catalog was introduced.
        if (input === "GMT") await testServer.setLegacyEventTimezone(event.id);
        const route = "/events/" + event.id;
        await visit(owner, route + "/edit", "Edit Event");
        await zone(owner).click();
        assert.equal(await zoneOptions(owner).count(), geographicCount);
        await zone(owner).press("Escape");
        assert.match(await zone(owner).inputValue(), /^Saved: /);
        assert.equal(await selectedZone(owner).inputValue(), input);
        if (input === "Etc/GMT-8") await capture(owner, "timezone-saved-offset");
        await owner.locator("#event-title").fill(title + " updated");
        const updated = await action(owner, "PATCH", route, 200, () => button(owner, "Save changes").click());
        assert.equal("timezone" in updated.request().postDataJSON(), false);
        verifySchedule(await updated.json(), input);
        verifySchedule(await api(owner.request, "GET", route, 200), input);

        await visit(owner, route + "/edit", "Edit Event");
        await zone(owner).fill("Australia/Eucla");
        await zone(owner).press("ArrowDown");
        await zone(owner).press("Enter");
        const replaced = await action(owner, "PATCH", route, 200, () => button(owner, "Save changes").click());
        verifySchedule(await replaced.json(), "Australia/Eucla");
      }
    });

    await check("The self-organizer entry is static and own public URLs redirect to My Profile", async () => {
      await visit(owner, "/events/event-1?from=hosting", "Tennis Meetup");
      const organizer = owner.locator(".event-organizer");
      await organizer.getByText("Organized by Alex Morgan").waitFor();
      assert.equal(await organizer.locator("img").count(), 1);
      assert.equal(await organizer.locator("a, button, [tabindex]").count(), 0);
      assert.equal(await organizer.getByText("Hosted by you").count(), 1);
      assert.equal(await organizer.locator(".event-organizer-identity").evaluate((node) =>
        getComputedStyle(node).textDecorationLine), "none");
      await organizer.getByText("Organized by Alex Morgan").click();
      assert.equal(new URL(owner.url()).pathname, "/events/event-1");
      await role(owner, "link", "Edit Event").waitFor();
      await capture(owner, "self-organizer");
      await owner.setViewportSize({ width: 320, height: 852 });
      await capture(owner, "self-organizer");
      await owner.setViewportSize({ width: 393, height: 852 });
      for (const url of ["/discover/user-alex", "/connections/user-alex", "/discover/user-alex?event=event-1&from=hosting"]) {
        await visit(owner, url, "My Profile");
        assert.equal(new URL(owner.url()).pathname, "/profile");
        assert.equal(await activeNav(owner).innerText(), "Profile");
      }
    });

    await check("Another organizer retains a keyboard-accessible profile link and event-context return", async () => {
      await api(owner.request, "POST", "/events/event-2/rsvp", 200, "user-alex");
      await visit(owner, "/events/event-2?from=joined", "Board Game Night");
      const organizer = role(owner, "link", "Organized by Jordan Lee");
      await organizer.focus();
      await organizer.press("Enter");
      await heading(owner, "Jordan Lee").waitFor();
      assert.equal(new URL(owner.url()).pathname, "/discover/user-jordan");
      assert.equal(await activeNav(owner).innerText(), "Events");
      await button(owner, "Send connection request").waitFor();
      await button(owner, "Back to Event Details").click();
      await organizer.waitFor();
      assert.equal(new URL(owner.url()).search, "?from=joined");
    });

    const toAlex = { recipientId: "user-alex" };
    const accepted = await api(owner.request, "POST", "/connections/requests", 201, "user-jordan", toAlex);
    await api(owner.request, "PATCH", "/connections/requests/" + accepted.id, 200, "user-alex", { status: "accepted" });
    const request = await api(owner.request, "POST", "/connections/requests", 201, "user-taylor", toAlex);
    await api(owner.request, "POST", "/connections/requests", 201, "user-alex", { recipientId: "user-priya" });


await check("[Maurice] Shared interests display accurately on mobile", async () => {
  await visit(owner, "/discover", "Discover People");

  const taylor = person(results(owner), "Taylor Brooks");
  const priya = person(results(owner), "Priya Patel");

  await taylor.waitFor();
  await priya.waitFor();

  // Alex and Taylor both have Hiking.
  assert.deepEqual(
    await taylor.locator(".shared-interest").allTextContents(),
    ["Hiking"]
  );

  assert.equal(await taylor.locator(".shared-interest-label").innerText(), "1 shared interest");
  assert.equal(await taylor.locator(".other-interests").count(), 0);

  // Alex and Priya have no shared interests.
  assert.equal(
    await priya.locator(".shared-interest").count(),
    0
  );

  assert.equal(
    await priya.locator(".no-shared-interests").innerText(),
    "No shared interests"
  );

  assert.equal(
    await priya.locator(".other-interests").innerText(),
    "Study Groups · Food & Dining"
  );

  // Verify card readability at different mobile widths.
  try {
    for (const { width, height } of [{ width: 320, height: 852 }, { width: 390, height: 844 }]) {
      await owner.setViewportSize({ width, height });

      for (const card of [taylor, priya]) {
        assert(await card.isVisible());

        const fits = await card.evaluate((element) =>
          element.scrollWidth <= element.clientWidth
        );

        assert(fits, "PersonCard should not overflow");
      }

      await capture(owner, "shared-interests");
    }

    await taylor.click();
    await owner.getByRole("heading", { name: "Taylor Brooks", level: 1 }).waitFor();
    assert.equal(await heading(owner, "Shared interests").count(), 0);
    assert.equal(await owner.getByText("1 shared interest", { exact: true }).count(), 1);
    assert.equal(await owner.locator(".user-profile-interest").count(), 3);
    assert.deepEqual(await owner.getByRole("list", { name: "Interests" })
      .getByRole("listitem").allTextContents(), ["Hiking Shared interest", "Music & Concerts", "Gaming"]);
    await capture(owner, "public-profile-interests");
  } finally {
    await owner.setViewportSize({ width: 393, height: 852 });
  }
});


    await check("Discover excludes accepted connections in the list, search, and interest filters while retaining pending profiles", async () => {
      await visit(owner, "/discover", "Discover People");
      await person(results(owner), "Taylor Brooks").waitFor();
      await person(results(owner), "Priya Patel").waitFor();
      assert.equal(await person(results(owner), "Alex Morgan").count(), 0);
      assert.equal(await person(results(owner), "Jordan Lee").count(), 0);
      await capture(owner, "discover-eligible");
      await owner.setViewportSize({ width: 320, height: 852 });
      await capture(owner, "discover-eligible");
      await owner.setViewportSize({ width: 393, height: 852 });
      await search(owner, "Jordan Lee");
      await search(owner, "jordanlee");
      const matchingInterests = await action(owner, "GET", "/users", 200,
        () => owner.getByRole("searchbox").fill("music & concerts"));
      assert((await matchingInterests.json()).some((record) => record.id === "user-taylor"
        && record.interests.includes("Music")));
      await person(results(owner), "Taylor Brooks").waitFor();
      assert.equal(await person(results(owner), "Priya Patel").count(), 0);
      await owner.getByRole("searchbox").fill("");
      await owner.locator(".browse-filters summary").click();
      await role(owner, "checkbox", "Music & Concerts").check();
      await person(results(owner), "Taylor Brooks").waitFor();
      assert.equal(await person(results(owner), "Jordan Lee").count(), 0);
      await capture(owner, "discover-music-filter");
      await person(results(owner), "Taylor Brooks").click();
      await button(owner, "Accept").waitFor();
      await button(owner, "Back to People").click();
      await person(results(owner), "Taylor Brooks").waitFor();
      assert.equal(await role(owner, "checkbox", "Music & Concerts").isChecked(), true);
      await button(owner, "Clear filters").click();
      await person(results(owner), "Priya Patel").click();
      await button(owner, "Cancel request").waitFor();
      const stillListed = await api(owner.request, "GET", "/users?interest=Music", 200, "user-alex");
      assert(stillListed.some((record) => record.id === "user-jordan"));
      await visit(owner, "/discover/user-jordan", "Jordan Lee");
      await button(owner, "Disconnect").waitFor();
      await visit(owner, "/connections", "Connections");
      const suggestions = owner.locator(".connections-section").filter({ has: heading(owner, "Suggested People") });
      await person(suggestions, "Sam Rivera").waitFor();
      for (const name of ["Alex Morgan", "Jordan Lee", "Taylor Brooks", "Priya Patel"]) {
        assert.equal(await person(suggestions, name).count(), 0);
      }
    });

    await check("Discover suppresses results during relationship loading and errors and retries safely", async () => {
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      const pattern = "**/api/users/user-alex/connections";
      const fail = async (route) => {
        await gate;
        await route.fulfill({ status: 503, json: { error: { message: "Temporary connection read failure." } } });
      };
      await owner.route(pattern, fail);
      try {
        const directory = owner.waitForResponse((response) => new URL(response.url()).pathname === "/api/users");
        await visit(owner, "/discover", "Discover People");
        assert.equal((await directory).status(), 200);
        await results(owner).getByRole("status").getByText("Loading people...").waitFor();
        assert.equal(await results(owner).locator(".person-card").count(), 0);
      } finally {
        release();
      }
      await results(owner).getByRole("alert").filter({ hasText: "Could not check your connections." }).waitFor();
      assert.equal(await results(owner).locator(".person-card, .browse-message[role=status]").count(), 0);
      await capture(owner, "discover-relationship-retry");
      await owner.unroute(pattern, fail);
      await action(owner, "GET", "/users/user-alex/connections", 200, () => button(owner, "Retry connections").click());
      await person(results(owner), "Taylor Brooks").waitFor();
      assert.equal(await person(results(owner), "Jordan Lee").count(), 0);
    });

    await check("Accept and disconnect revalidate eligibility in both browser sessions", async () => {
      await visit(peer, "/discover", "Discover People");
      await peer.getByRole("searchbox").fill("alexmorgan");
      await person(results(peer), "Alex Morgan").waitFor();
      await visit(owner, "/connections", "Connections");
      const accept = owner.locator(".connection-request").filter({ has: person(owner, "Taylor Brooks") });
      await action(owner, "PATCH", "/connections/requests/" + request.id, 200, () => button(accept, "Accept").click());

      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      const pattern = "**/api/users/user-taylor/connections";
      const hold = async (route) => {
        await gate;
        await route.continue();
      };
      await peer.route(pattern, hold);
      try {
        await Promise.all([peer.waitForRequest(pattern), foreground(peer)]);
        await results(peer).getByRole("status").getByText("Loading people...").waitFor();
        assert.equal(await person(results(peer), "Alex Morgan").count(), 0);
      } finally {
        release();
      }
      await results(peer).getByText("No people found.", { exact: true }).waitFor();
      await peer.unroute(pattern, hold);
      await visit(owner, "/discover", "Discover People");
      await search(owner, "Taylor Brooks");
      await visit(peer, "/connections/user-alex", "Alex Morgan");
      await button(peer, "Disconnect").click();
      const dialog = peer.getByRole("dialog");
      await action(peer, "DELETE", "/users/user-taylor/connections/user-alex", 204,
        () => button(dialog, "Disconnect").click());
      await button(peer, "Send connection request").waitFor();
      await foreground(owner);
      await person(results(owner), "Taylor Brooks").waitFor();
      await visit(peer, "/discover", "Discover People");
      await person(results(peer), "Alex Morgan").waitFor();
    });

await check("[Maurice] Recovers when a successful connection response is lost", async () => {
  await visit(owner, "/discover/user-taylor", "Taylor Brooks");

  const send = button(owner, "Send connection request");
  const pattern = "**/api/connections/requests";

  await send.waitFor();

  let attempts = 0;

const loseResponse = async (route) => {
  if (route.request().method() !== "POST") {
    return route.continue();
  }

  attempts++;

  const response = await route.fetch();

  assert.equal(response.status(), 201);

  await route.abort("failed");
};

  await owner.route(pattern, loseResponse);

  try {
    await send.click();

    await button(owner, "Cancel request").waitFor();

    const pending = await api(
      owner.request,
      "GET",
      "/users/user-alex/connection-requests",
      200,
      "user-alex"
    );

    const matching = pending.filter(
      (request) => request.recipientId === "user-taylor"
    );

    assert.equal(matching.length, 1);
    assert.equal(matching[0].status, "pending");
    assert.equal(attempts, 1);

    await verifyFeedback(owner, "Connection request sent.");
    assert.equal(await owner.getByRole("alert").count(), 0);
  } finally {
    await owner.unroute(pattern, loseResponse);
  }

  await button(owner, "Cancel request").click();
  await send.waitFor();
});
  
await check("[Maurice] Recovers from concurrent reverse-direction requests", async () => {
  await visit(owner, "/discover/user-taylor", "Taylor Brooks");

  const send = button(owner, "Send connection request");
  const pattern = "**/api/connections/requests";

  await send.waitFor();

  let attempts = 0;

  const concurrentRequest = async (route) => {
    attempts += 1;

    await api(
      peer.request,
      "POST",
      "/connections/requests",
      201,
      "user-taylor",
      { recipientId: "user-alex" }
    );

    await route.continue();
  };

  await owner.route(pattern, concurrentRequest);

  try {
    await action(
      owner,
      "POST",
      "/connections/requests",
      409,
      () => send.click()
    );

    await button(owner, "Accept").waitFor();
    await button(owner, "Decline").waitFor();
    await verifyFeedback(owner, "This person has already sent you a request.");
    assert.equal(await owner.getByRole("alert").count(), 0);

    assert.equal(attempts, 1);

    const pending = await api(
      owner.request,
      "GET",
      "/users/user-alex/connection-requests",
      200,
      "user-alex"
    );

    const matching = pending.filter((request) =>
      request.senderId === "user-taylor" ||
      request.recipientId === "user-taylor"
    );

    assert.equal(matching.length, 1);
    assert.equal(matching[0].senderId, "user-taylor");
    assert.equal(matching[0].status, "pending");
  } finally {
    await owner.unroute(pattern, concurrentRequest);
  }

  await button(owner, "Decline").click();
  await send.waitFor();
});

await check("[Maurice] Failed relationship retrieval can be retried", async () => {
  const pattern = "**/api/users/user-alex/connections";

  const failure = async (route) => {
    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Could not load connections."
        }
      }
    });
  };

  await owner.route(pattern, failure);

  try {
    await visit(owner, "/discover/user-taylor", "Taylor Brooks");

    await owner.getByRole("alert").filter({
      hasText: "Could not load connections."
    }).waitFor();

    assert.equal(
      await button(owner, "Send connection request").count(),
      0
    );

    await button(owner, "Retry connections").waitFor();
  } finally {
    await owner.unroute(pattern, failure);
  }

  await button(owner, "Retry connections").click();

  await button(owner, "Send connection request").waitFor();
});
async function verifyFeedback(page, message) {
  const notification = page.getByRole("region", {
    name: "Notification"
  });

  await notification.getByText(message, {
    exact: true
  }).waitFor();

  await button(notification, "Dismiss notification").click();

  await notification.waitFor({ state: "hidden" });
}

await check("[Maurice] All connection actions display success feedback", async () => {
  await visit(owner, "/discover/user-taylor", "Taylor Brooks");

  // Send
  await button(owner, "Send connection request").click();
  await verifyFeedback(owner, "Connection request sent.");
  await button(owner, "Cancel request").waitFor();

  // Cancel
  await button(owner, "Cancel request").click();
  await verifyFeedback(owner, "Connection request cancelled.");
  await button(owner, "Send connection request").waitFor();

  // Send again
  await button(owner, "Send connection request").click();
  await verifyFeedback(owner, "Connection request sent.");
  await button(owner, "Cancel request").waitFor();

  // Decline from the recipient's Connections page
  await visit(peer, "/connections", "Connections");

  const incoming = peer.locator(".connection-request").filter({
    has: person(peer, "Alex Morgan")
  });

  await button(incoming, "Decline").click();
  await verifyFeedback(peer, "Connection request declined.");
  await incoming.waitFor({ state: "detached" });

  // Send again
  await visit(owner, "/discover/user-taylor", "Taylor Brooks");
  await button(owner, "Send connection request").click();
  await verifyFeedback(owner, "Connection request sent.");
  await button(owner, "Cancel request").waitFor();

  // Accept
  await visit(peer, "/discover/user-alex", "Alex Morgan");
  await button(peer, "Accept").click();
  await verifyFeedback(peer, "Connection request accepted.");
  await button(peer, "Disconnect").waitFor();

  // Disconnect
  await button(peer, "Disconnect").click();

  const dialog = peer.getByRole("dialog");

  await button(dialog, "Disconnect").click();
  await verifyFeedback(peer, "Connection removed.");

  await button(peer, "Send connection request").waitFor();
});

await check("[Maurice] Pending connection actions prevent repeat clicks and display errors", async () => {
  await visit(owner, "/discover/user-taylor", "Taylor Brooks");

  const send = button(owner, "Send connection request");
  const pattern = "**/api/connections/requests";

  await send.waitFor();

  let attempts = 0;
  let release;

  const held = new Promise((resolve) => {
    release = resolve;
  });

  const failure = async (route) => {
    attempts += 1;

    await held;

    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Please try again."
        }
      }
    });
  };

  await owner.route(pattern, failure);

  try {
    await send.click();

    await owner.getByText(
      "Sending connection request.",
      { exact: false }
    ).or(
      owner.getByText("Sending connection request…", {
        exact: true
      })
    ).waitFor();

    assert.equal(await send.isDisabled(), true);
    assert.equal(await send.getAttribute("aria-busy"), "true");

    // Attempt another click while the request is pending.
    await send.evaluate((element) => element.click());

    assert.equal(attempts, 1);

    release();

    await owner.getByRole("alert").filter({
      hasText: "Please try again."
    }).waitFor();

    assert.equal(
      await owner.getByRole("region", {
        name: "Notification"
      }).count(),
      0
    );
  } finally {
    release();
    await owner.unroute(pattern, failure);
  }

  // Retry after the failed request.
  await send.click();

  await verifyFeedback(owner, "Connection request sent.");
  await button(owner, "Cancel request").waitFor();

  // Clean up.
  await button(owner, "Cancel request").click();

  await verifyFeedback(owner, "Connection request cancelled.");
  await send.waitFor();
});

const sam = await setUpPage(
  browser, errors, "user-sam", "America/New_York"
);

const chris = await setUpPage(
  browser, errors, "user-chris", "America/New_York"
);

await check("[Maurice] Discovery ranking and cards handle empty interests", async () => {
  await api(peer.request, "PATCH", "/users/user-taylor",
    200, "user-taylor", { interests: ["Hiking", "Music", "Games", "Food"] });
  await api(
    sam.request, "PATCH", "/users/user-sam",
    200, "user-sam",
    { interests: ["Hiking", "Music", "Games", "Food"] }
  );

  await api(
    chris.request, "PATCH", "/users/user-chris",
    200, "user-chris",
    { interests: [] }
  );

  await visit(sam, "/discover", "Discover People");

  const taylor = person(results(sam), "Taylor Brooks");
  const chrisCard = person(results(sam), "Chris Nguyen");

  await taylor.waitFor();
  await chrisCard.waitFor();

  // Verify relevance ranking in the actual browser.
  assert.deepEqual(
    await results(sam).locator(".person-card h2").allTextContents(),
    [
      "Taylor Brooks",
      "Alex Morgan",
      "Jordan Lee",
      "Priya Patel",
      "Chris Nguyen"
    ]
  );

  // Taylor shares four interests, with three named in the preview.
  assert.deepEqual(
    await taylor.locator(".shared-interest").allTextContents(),
    ["Hiking", "Music & Concerts", "Gaming"]
  );
  assert.equal(await taylor.locator(".shared-interest-label").innerText(), "4 shared interests");
  assert.equal(await taylor.locator(".interest-overflow [aria-hidden]").innerText(), "+1");
  const lastLabel = await taylor.locator(".shared-interest").last().boundingBox();
  const overflow = await taylor.locator(".interest-overflow").boundingBox();
  assert.equal(overflow.y, lastLabel.y);
  await api(peer.request, "PATCH", "/users/user-taylor",
    200, "user-taylor", { interests: ["Hiking", "Music", "Games"] });

  // Chris has an empty interest list.
  assert.equal(
    await chrisCard.locator(".shared-interest").count(), 0
  );

  assert.equal(
    await chrisCard.locator(".no-shared-interests").innerText(),
    "No shared interests"
  );

  assert.equal(await chrisCard.locator(".other-interests").count(), 0);

  // Clear the signed-in user's interests.
  await api(
    sam.request, "PATCH", "/users/user-sam",
    200, "user-sam", { interests: [] }
  );

  await visit(sam, "/discover", "Discover People");
  await taylor.waitFor();

  assert.equal(
    await results(sam).locator(".shared-interest").count(), 0
  );

  // With no shared interests, results use the ID tie-breaker.
  assert.deepEqual(
    await results(sam).locator(".person-card h2").allTextContents(),
    [
      "Alex Morgan",
      "Chris Nguyen",
      "Jordan Lee",
      "Priya Patel",
      "Taylor Brooks"
    ]
  );
});

await check("[Maurice] Discovery handles failed and empty results", async () => {
  const pattern = /\/api\/users(?:\?.*)?$/;

  const failure = async (route) => {
    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Could not load people."
        }
      }
    });
  };

  await sam.route(pattern, failure);

  try {
    await visit(sam, "/discover", "Discover People");

    await results(sam).getByRole("alert").filter({
      hasText: "Could not load people."
    }).waitFor();

    assert.equal(
      await results(sam).locator(".person-card").count(), 0
    );

    await button(sam, "Retry people").waitFor();
  } finally {
    await sam.unroute(pattern, failure);
  }

  // Retry and recover.
  await button(sam, "Retry people").click();

  await person(results(sam), "Taylor Brooks").waitFor();

  // Search for a nonexistent profile.
  await sam.getByRole("searchbox").fill("nonexistent-profile-257");

  await results(sam).getByText("No people found.", {
    exact: true
  }).waitFor();

  assert.equal(
    await results(sam).locator(".person-card").count(), 0
  );

  // Clearing the search should restore results.
  await sam.getByRole("searchbox").fill("");

  await person(results(sam), "Taylor Brooks").waitFor();
});

async function verifyRelationship(expectedStatus) {
  for (const [page, userId, otherId] of [
    [sam, "user-sam", "user-chris"],
    [chris, "user-chris", "user-sam"]
  ]) {
    const requests = await api(
      page.request, "GET",
      `/users/${userId}/connection-requests`,
      200, userId
    );

    const connections = await api(
      page.request, "GET",
      `/users/${userId}/connections`,
      200, userId
    );

    const pending = requests.filter((request) =>
      request.senderId === otherId ||
      request.recipientId === otherId
    );

    const accepted = connections.filter(
      (person) => person.id === otherId
    );

    assert.equal(
      pending.length,
      expectedStatus === "pending" ? 1 : 0
    );

    assert.equal(
      accepted.length,
      expectedStatus === "accepted" ? 1 : 0
    );
  }
}

async function failConnectionAction(
  page, method, url, control, scope = page
) {
  const pattern = "**/api" + url;

  const failure = async (route) => {
    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Please try again."
        }
      }
    });
  };

  await page.route(pattern, failure);

  try {
    await action(page, method, url, 503, () => control.click());

    await scope.getByRole("alert").filter({
      hasText: "Please try again."
    }).waitFor();

    assert.equal(
      await page.getByRole("region", {
        name: "Notification"
      }).count(),
      0
    );
  } finally {
    await page.unroute(pattern, failure);
  }
}

await check("[Maurice] Connection lifecycle matches backend records", async () => {
  const samRoute = "/discover/user-sam";
  const chrisRoute = "/discover/user-chris";

  // Initially, neither user has an active relationship.
  await verifyRelationship("none");

  await visit(sam, chrisRoute, "Chris Nguyen");

  const send = button(sam, "Send connection request");

  // Send a connection request.
  const response = await action(
    sam, "POST", "/connections/requests", 201,
    () => send.click()
  );

  const request = await response.json();

  await verifyFeedback(sam, "Connection request sent.");
  await button(sam, "Cancel request").waitFor();
  await verifyRelationship("pending");

  // Reject duplicate requests in both directions.
  await api(
    sam.request, "POST", "/connections/requests",
    409, "user-sam",
    { recipientId: "user-chris" }
  );

  await api(
    chris.request, "POST", "/connections/requests",
    409, "user-chris",
    { recipientId: "user-sam" }
  );

  await verifyRelationship("pending");

  // Failed decline must preserve the pending relationship.
  await visit(chris, samRoute, "Sam Rivera");

  await failConnectionAction(
    chris,
    "PATCH",
    "/connections/requests/" + request.id,
    button(chris, "Decline")
  );

  await verifyRelationship("pending");

  // Recover when the retry commits but its response is lost.
  await chris.route("**/api/connections/requests/" + request.id, async (route) => {
    assert.equal((await route.fetch()).status(), 200);
    await route.abort("failed");
  }, { times: 1 });
  await button(chris, "Decline").click();

  await verifyFeedback(chris, "This connection request is no longer pending.");
  assert.equal(await chris.getByRole("alert").count(), 0);
  await verifyRelationship("none");

  // Send another request.
  await visit(sam, chrisRoute, "Chris Nguyen");

  const secondResponse = await action(
    sam, "POST", "/connections/requests", 201,
    () => send.click()
  );

  const secondRequest = await secondResponse.json();

  await verifyFeedback(sam, "Connection request sent.");
  await verifyRelationship("pending");

  // Failed cancellation must preserve the pending request.
  await failConnectionAction(
    sam,
    "PATCH",
    "/connections/requests/" + secondRequest.id,
    button(sam, "Cancel request")
  );

  await verifyRelationship("pending");

  // Recover the pending-list change when cancellation commits without a response.
  await sam.route("**/api/connections/requests/" + secondRequest.id, async (route) => {
    assert.equal((await route.fetch()).status(), 200);
    await route.abort("failed");
  }, { times: 1 });
  await button(sam, "Cancel request").click();

  await verifyFeedback(sam, "This connection request is no longer pending.");
  assert.equal(await sam.getByRole("alert").count(), 0);
  await verifyRelationship("none");

  // Send a third request and accept it.
  await send.click();

  await verifyFeedback(sam, "Connection request sent.");
  await verifyRelationship("pending");

  await visit(chris, samRoute, "Sam Rivera");
  await button(chris, "Accept").click();

  await verifyFeedback(chris, "Connection request accepted.");
  await verifyRelationship("accepted");

  // An accepted connection cannot receive another request.
  await api(
    sam.request, "POST", "/connections/requests",
    409, "user-sam",
    { recipientId: "user-chris" }
  );

  // Attempt to disconnect.
  await button(chris, "Disconnect").click();

  const dialog = chris.getByRole("dialog");

  // Failed disconnect must preserve the accepted relationship.
  await failConnectionAction(
    chris,
    "DELETE",
    "/users/user-chris/connections/user-sam",
    button(dialog, "Disconnect"),
    dialog
  );

  await verifyRelationship("accepted");

  // Successfully retry disconnecting.
  await button(dialog, "Disconnect").click();

  await verifyFeedback(chris, "Connection removed.");
  await button(chris, "Send connection request").waitFor();

  await verifyRelationship("none");

  // Both users should see the disconnected status.
  await visit(sam, chrisRoute, "Chris Nguyen");
  await send.waitFor();
});



await check("[Maurice] My Events retains cards during refresh", async () => {
  const page = await setUpPage(
    browser, errors, "user-alex", "America/New_York"
  );

  await page.bringToFront();
  await visit(page, "/my-events?tab=hosting", "My Events");

  const event = heading(page, "Tennis Meetup");
  await event.waitFor();

  const pattern = "**/api/users/user-alex/events";

  let release;

  const held = new Promise((resolve) => {
    release = resolve;
  });

  const hold = async (route) => {
    const response = await route.fetch();

    await held;

    await route.fulfill({ response });
  };

  await page.route(pattern, hold);

  const indicator = page.getByText(
    "Refreshing your events...",
    { exact: true }
  );

  try {
    await Promise.all([
      page.waitForRequest(pattern),
      foreground(page)
    ]);

    await indicator.waitFor();

    assert.equal(await event.isVisible(), true);

    release();

    await indicator.waitFor({ state: "hidden" });
    await event.waitFor();
  } finally {
    release();

    await page.unrouteAll({ behavior: "wait" });
    await page.context().close();
  }
});


await check("[Maurice] People empty states provide useful next actions", async () => {
  await visit(sam, "/discover", "Discover People");

  await person(results(sam), "Taylor Brooks").waitFor();

  // Apply an interest filter.
  await sam.locator(".browse-filters summary").click();
  await role(sam, "checkbox", "Music & Concerts").check();

  const search = sam.getByRole("searchbox");

  await search.fill("nonexistent-person-259");

  await results(sam).getByText(
    "No people found.",
    { exact: true }
  ).waitFor();

  assert.equal(
    await results(sam).getByRole("alert").count(), 0
  );

  // Reset both search and filters.
  await button(sam, "Reset people search").click();

  await person(results(sam), "Taylor Brooks").waitFor();

  assert.equal(await search.inputValue(), "");

  assert.equal(
    await sam.locator('input[name="interest"]:checked').count(),
    0
  );

  // Simulate an empty People directory.
  const pattern = /\/api\/users(?:\?.*)?$/;

  const empty = (route) => route.fulfill({
    status: 200,
    json: []
  });

  await sam.route(pattern, empty);

  try {
    await visit(sam, "/discover", "Discover People");

    await results(sam).getByText(
      "No people found.",
      { exact: true }
    ).waitFor();

    await sam.getByRole("link", {
      name: "View connections",
      exact: true
    }).click();

    await heading(sam, "Connections").waitFor();

    await sam.getByText("No suggestions right now.", {
      exact: true
    }).waitFor();

    await sam.getByRole("link", {
      name: "Discover Events",
      exact: true
    }).click();

    await heading(sam, "Discover Events").waitFor();
  } finally {
    await sam.unroute(pattern, empty);
  }
});

await check("[Maurice] Connection empty states are distinct from failures", async () => {
  const pattern = "**/api/users/user-sam/connections";

  const failure = (route) => route.fulfill({
    status: 503,
    json: {
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Could not load connections."
      }
    }
  });

  await sam.route(pattern, failure);

  try {
    await visit(sam, "/connections", "Connections");

    await sam.getByRole("alert").filter({
      hasText: "Could not load connections."
    }).waitFor();

    // Failed requests must not display empty lists.
    assert.equal(
      await sam.locator(".connection-empty").count(), 0
    );

    await button(sam, "Retry connections").waitFor();
  } finally {
    await sam.unroute(pattern, failure);
  }

  // Recover from the failed request.
  await button(sam, "Retry connections").click();

  for (const message of [
    "No incoming requests.",
    "No sent requests yet.",
    "No accepted connections yet."
  ]) {
    await sam.getByText(message, {
      exact: true
    }).waitFor();
  }

  assert.equal(await sam.getByRole("alert").count(), 0);

  // Navigate to People Discovery from the empty state.
  await sam.getByRole("link", {
    name: "Discover more",
    exact: true
  }).click();

  await heading(sam, "Discover People").waitFor();

  await person(results(sam), "Taylor Brooks").waitFor();
});

await check("[Maurice] Public profile recovers from network failure", async () => {
  const pattern = "**/api/users/user-taylor";

  const failure = (route) => route.abort("failed");

  await sam.route(pattern, failure);

  try {
    await sam.goto(origin + "/discover/user-taylor");

    await sam.getByRole("alert").filter({
      hasText: "Couldn't reach Doin."
    }).waitFor();

    await button(sam, "Retry profile").waitFor();
  } finally {
    await sam.unroute(pattern, failure);
  }

  await button(sam, "Retry profile").click();

  await heading(sam, "Taylor Brooks").waitFor();

  assert.equal(
    await sam.getByRole("alert").count(),
    0
  );
});

await check("[Maurice] Edit Profile can retry its initial load", async () => {
  const pattern = "**/api/users/user-sam";

  const failure = (route) => route.abort("failed");

  await sam.route(pattern, failure);

  try {
    await visit(sam, "/edit-profile", "Edit Profile");

    await sam.getByRole("alert").filter({
      hasText: "Your profile could not be loaded."
    }).waitFor();

    await button(sam, "Retry profile").waitFor();
  } finally {
    await sam.unroute(pattern, failure);
  }

  await button(sam, "Retry profile").click();

  const name = sam.locator('input[name="name"]');

  await name.waitFor();

  assert.equal(await name.inputValue(), "Sam Rivera");

  assert.equal(
    await sam.getByRole("alert").count(),
    0
  );
});

await check("[Maurice] Failed connection suggestions can be retried", async () => {
  const pattern = "**/api/users";

  const failure = (route) => route.abort("failed");

  await sam.route(pattern, failure);

  try {
    await visit(sam, "/connections", "Connections");

    await sam.getByRole("alert").filter({
      hasText: "Suggestions could not be loaded."
    }).waitFor();

    await button(sam, "Retry suggestions").waitFor();

    assert.equal(
      await sam.getByText("No suggestions right now.", {
        exact: true
      }).count(),
      0
    );
  } finally {
    await sam.unroute(pattern, failure);
  }

  await button(sam, "Retry suggestions").click();

  await sam.locator(".connection-suggested").first().waitFor();

  assert.equal(
    await sam.getByRole("alert").count(),
    0
  );
});





await check("[Maurice] Lost accept and disconnect responses recover profile counts without repeated writes", async () => {
  const incoming = await api(
    peer.request, "POST", "/connections/requests",
    201, "user-taylor", { recipientId: "user-alex" }
  );

  await visit(owner, "/discover/user-taylor", "Taylor Brooks");
  await button(owner, "Accept").waitFor();

  const count = async () => (
    await api(owner.request, "GET", "/users/user-taylor", 200, "user-alex")
  ).stats.connections;

  const waitForCount = (expected) => owner.waitForFunction(
    (value) => document.querySelector(".user-profile-stats dd")
      ?.textContent.trim() === String(value),
    expected
  );

  const initialCount = await count();
  await waitForCount(initialCount);

  // Simulate a successful accept with a lost response.
  const acceptPattern = "**/api/connections/requests/" + incoming.id;
  let accepts = 0;

  const loseAccept = async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();

    accepts++;
    assert.equal((await route.fetch()).status(), 200);
    await route.abort("failed");
  };

  await owner.route(acceptPattern, loseAccept);

  try {
    await button(owner, "Accept").click();
    await button(owner, "Disconnect").waitFor();
    await waitForCount(initialCount + 1);
    await verifyFeedback(owner, "Connection request accepted.");
    assert.equal(await owner.getByRole("alert").count(), 0);

    assert.equal(await count(), initialCount + 1);
    assert.equal(accepts, 1);
  } finally {
    await owner.unroute(acceptPattern, loseAccept);
  }

  // Simulate a successful disconnect with a lost response.
  const disconnectPattern = "**/api/users/user-alex/connections/user-taylor";
  const statusPattern = "**/api/users/user-alex/connections";

  let disconnects = 0;
  let failedChecks = 0;
  let blockStatus = false;

  const loseDisconnect = async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();

    disconnects++;
    assert.equal((await route.fetch()).status(), 204);

    blockStatus = true;
    await route.abort("failed");
  };

  const failStatus = async (route) => {
    if (!blockStatus) return route.continue();

    failedChecks++;

    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Could not load connections."
        }
      }
    });
  };

  await owner.route(disconnectPattern, loseDisconnect);
  await owner.route(statusPattern, failStatus);

  try {
    await button(owner, "Disconnect").click();

    const dialog = owner.getByRole("dialog");

    await button(dialog, "Disconnect").click();

    await dialog.getByRole("alert").filter({
      hasText: "Could not load connections."
    }).waitFor();

    const retry = button(dialog, "Retry status check");
    await retry.waitFor();

    assert.equal(await button(dialog, "Disconnect").isDisabled(), true);
    assert.equal(await button(dialog, "Keep connection").isDisabled(), true);
    assert(failedChecks > 0);
    assert.equal(disconnects, 1);

    // Restore the network and retry only the status check.
    blockStatus = false;
    await retry.click();

    await dialog.waitFor({ state: "hidden" });
    await button(owner, "Send connection request").waitFor();

    await waitForCount(initialCount);
    await verifyFeedback(owner, "Connection removed.");
    assert.equal(await owner.getByRole("alert").count(), 0);

    assert.equal(await count(), initialCount);
    assert.equal(disconnects, 1);
  } finally {
    await owner.unroute(disconnectPattern, loseDisconnect);
    await owner.unroute(statusPattern, failStatus);
  }
});
  
    assert.deepEqual(errors, []);
    await writeFile(path.join(output, "manifest.json"), JSON.stringify({
      browser: browser.version(), geographicCount, scenarios, screenshots, errors,
    }, null, 2));
    console.log(`${scenarios.length} timezone, organizer, and People discovery browser scenarios passed, ${screenshots.length} screenshots, zero uncaught page errors.`);
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      await testServer.close();
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
