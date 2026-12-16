const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { readFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const build = path.resolve(process.env.DOIN_CLIENT_DIR ?? path.join(__dirname, "../dist"));
const email = "browser-auth@example.test";
const password = "BrowserTest1!";
const cookieName = "doin_session";
const sessionMessage = "Your session ended. Please sign in again.";
const expiredMessage = "Your session has expired. Please sign in again.";
const networkMessage = "Couldn't reach Doin. Check your connection and try again.";
const heading = (page, name) => page.getByRole("heading", { name, exact: true }).waitFor();
const button = (page, name) => page.getByRole("button", { name, exact: true });
const nav = (page, name) => page.getByRole("navigation", { name: "Main navigation" })
  .getByRole("link", { name, exact: true }).click();

async function startFixture() {
  const jwtPath = path.resolve(__dirname, "../../back-end/src/shared/jwt.js");
  const { signSessionToken } = await import(pathToFileURL(jwtPath));
  const secret = randomBytes(32);
  const accounts = new Map();
  const sessions = new Map();
  const requests = [];
  const index = await readFile(path.join(build, "index.html"));
  const types = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
  let origin;
  let interestStatus = 200;

  function issueCookie(user) {
    const token = signSessionToken({
      userId: user.id,
      sessionId: randomUUID(),
      issuedAt: Math.floor(Date.now() / 1000),
    }, secret);
    sessions.set(token, { user });
    return token;
  }

  function json(response, status, body) {
    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify(body));
  }

  function failure(response, status, code, message) {
    json(response, status, { error: { code, message } });
  }

  async function body(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks));
  }

  const server = createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url, origin);
      if (!pathname.startsWith("/api/")) {
        const type = types[path.extname(pathname)];
        if (type) {
          const asset = await readFile(path.join(build, pathname));
          response.writeHead(200, { "Content-Type": type });
          return response.end(asset);
        }
        response.writeHead(200, { "Content-Type": "text/html" });
        return response.end(index);
      }

      const { method, headers } = request;
      requests.push({ method, pathname, mock: headers["mock-user-id"], bearer: headers.authorization });
      if (method === "POST" && headers.origin !== origin) {
        return failure(response, 403, "INVALID_ORIGIN", "The request origin is not trusted.");
      }
      const token = /(?:^|; )doin_session=([^;]+)/.exec(headers.cookie ?? "")?.[1];
      const session = sessions.get(token);

      if (pathname === "/api/auth/register" || pathname === "/api/auth/login") {
        const input = await body(request);
        let user = accounts.get(input.email);
        if (pathname.endsWith("/register")) {
          user = {
            id: randomUUID(), name: input.name, username: null, interests: [],
            imageUrl: "", bio: "", location: "", profileComplete: false,
          };
          accounts.set(input.email, user);
        } else if (!user || input.password !== password) {
          return failure(response, 401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
        }
        if (session) session.failure = "SESSION_REVOKED";
        response.setHeader("Set-Cookie", `${cookieName}=${issueCookie(user)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`);
        return json(response, pathname.endsWith("/register") ? 201 : 200, user);
      }
      if (pathname === "/api/auth/logout") {
        if (session) session.failure = "SESSION_REVOKED";
        response.setHeader("Set-Cookie", `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
        response.writeHead(204);
        return response.end();
      }
      if (pathname === "/api/interests") {
        if (interestStatus === 401) return failure(response, 401, "AUTH_REQUIRED", "Catalog unavailable.");
        return json(response, 200, ["Coffee", "Art", "Hiking"]);
      }
      if (!session || session.failure) {
        return failure(response, 401, session?.failure ?? (token ? "INVALID_TOKEN" : "AUTH_REQUIRED"), "Sign in to continue.");
      }

      const user = session.user;
      if (pathname === "/api/users/me" || pathname === `/api/users/${user.id}`) {
        return json(response, 200, user);
      }
      if (pathname === `/api/users/${user.id}/interests`) {
        user.interests = (await body(request)).interests;
        return json(response, 200, user);
      }
      if (pathname === "/api/profiles") {
        const { name, username, bio, location, imageUrl } = await body(request);
        Object.assign(user, { name, username, bio, location, imageUrl, profileComplete: true });
        return json(response, 200, user);
      }
      if (pathname === "/api/users" || ["connections", "connection-requests"].some((kind) => {
        return pathname === `/api/users/${user.id}/${kind}`;
      })) {
        return json(response, 200, []);
      }
      failure(response, 404, "NOT_FOUND", "Unexpected fixture request.");
    } catch (error) {
      if (!response.headersSent) failure(response, 500, "FIXTURE_ERROR", error.message);
      else response.destroy(error);
    }
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    requests,
    setInterestStatus(status) { interestStatus = status; },
    invalidate(token, code) { sessions.get(token).failure = code; },
    issueCookieForReturningUser() { return issueCookie(accounts.get(email)); },
    async close() {
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    },
  };
}

async function fillLogin(page, submittedPassword = password) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(submittedPassword);
}

async function getCookie(page, origin) {
  return (await page.context().cookies(origin)).find(({ name }) => name === cookieName);
}

async function assertMobileLayout(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const form = await page.locator("main").boundingBox();
  assert.ok(form && form.x >= 0 && form.x + form.width <= page.viewportSize().width + 1);
}

async function main() {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
  const fixture = await startFixture();
  const { origin } = fixture;
  let browser;

  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(7000);
    await page.goto(`${origin}/profile`);
    await heading(page, "Welcome back");
    assert.equal(await page.getByText(/session (ended|has expired)/i).count(), 0);
    await assertMobileLayout(page);

    await page.evaluate(() => sessionStorage.setItem("doin.currentUserId", "legacy"));
    await page.goto(`${origin}/register`);
    await heading(page, "Create an account");
    await page.getByLabel("Full name").fill("Browser Auth");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password").fill(password);
    await assertMobileLayout(page);
    fixture.setInterestStatus(401);
    await button(page, "Continue").click();
    await heading(page, "What do you enjoy doing with others?");
    await page.getByRole("alert").filter({ hasText: "Catalog unavailable." }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/select-interests");

    const cookie = await getCookie(page, origin);
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, "Strict");
    assert.equal(cookie.value.split(".").length, 3);
    assert.deepEqual(await page.evaluate(() => ({
      cookies: document.cookie,
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
    })), { cookies: "", local: [], session: [] });

    fixture.setInterestStatus(200);
    await button(page, "Retry interests").click();
    await button(page, "Coffee & Conversation").click();
    await button(page, "Next").click();
    await heading(page, "Set up your profile");
    await page.reload();
    await heading(page, "Set up your profile");
    await page.getByLabel("Username").fill("browser_auth");
    await page.getByLabel("Short bio").fill("Ready to meet people.");
    await button(page, "Finish setup").click();
    await heading(page, "My Profile");
    await page.getByText("Ready to meet people.", { exact: true }).waitFor();
    await page.getByText("Coffee & Conversation", { exact: true }).waitFor();

    await page.setViewportSize({ width: 393, height: 852 });
    await page.route("**/api/users/me", (route) => route.abort(), { times: 1 });
    await page.reload();
    await page.getByRole("alert").filter({ hasText: networkMessage }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/profile");
    await button(page, "Retry").click();
    await page.getByText("Ready to meet people.", { exact: true }).waitFor();
    await assertMobileLayout(page);
    await page.route("**/api/users", (route) => route.fulfill({
      status: 401, json: { error: { code: "INVALID_MOCK_IDENTITY", message: "Legacy endpoint unavailable." } },
    }), { times: 1 });
    await nav(page, "People");
    await page.getByRole("alert").filter({ hasText: "Legacy endpoint unavailable." }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/discover");
    await nav(page, "Profile");
    console.log("Registration, public 401 isolation, onboarding, HttpOnly storage, restore retry, and mobile layouts passed.");

    await page.route("**/api/auth/logout", (route) => route.abort(), { times: 1 });
    await button(page, "Log Out").click();
    const logoutMessage = "Could not confirm logout. Couldn't confirm whether the request succeeded. Check whether the action completed before trying again.";
    await page.getByRole("region", { name: "Notification", exact: true })
      .locator(".doin-toast--error").getByText(logoutMessage, { exact: true }).waitFor();
    await page.locator("[aria-live=assertive]")
      .getByText(logoutMessage, { exact: true }).waitFor({ state: "attached" });
    assert.equal(new URL(page.url()).pathname, "/profile");
    assert.equal((await getCookie(page, origin)).value, cookie.value);
    await button(page, "Log Out").click();
    await heading(page, "Meet people. Do things together.");
    assert.equal(await getCookie(page, origin), undefined);
    assert.equal(await page.evaluate(async () => (await fetch("/api/auth/logout", { method: "POST" })).status), 204);

    await page.goto(`${origin}/login`);
    await fillLogin(page, "WrongPassword!");
    await button(page, "Log in").click();
    await page.getByRole("alert").filter({ hasText: "Email or password is incorrect." }).waitFor();
    assert.equal(await page.getByText(sessionMessage, { exact: true }).count(), 0);

    const hold = Promise.withResolvers();
    let interceptedLogins = 0;
    const gateLogin = async (route) => {
      interceptedLogins += 1;
      await hold.promise;
      await route.continue();
    };
    await page.route("**/api/auth/login", gateLogin);
    await fillLogin(page);
    await button(page, "Log in").click();
    const pending = button(page, "Logging in…");
    await pending.waitFor();
    assert.equal(await pending.isDisabled(), true);
    await page.locator("form").dispatchEvent("submit");
    const registrations = fixture.requests.filter(({ pathname }) => pathname === "/api/auth/register").length;
    await page.getByRole("link", { name: "Create an account", exact: true }).click();
    await heading(page, "Create an account");
    assert.equal(await page.locator('form button[type="submit"]').isDisabled(), true);
    await page.locator("form").dispatchEvent("submit");
    hold.resolve();
    await heading(page, "Discover People");
    assert.equal(interceptedLogins, 1);
    assert.equal(fixture.requests.filter(({ pathname }) => pathname === "/api/auth/register").length, registrations);
    await page.unroute("**/api/auth/login", gateLogin);
    console.log("Server logout, repeated logout, invalid credentials, serialized login, and returning-user navigation passed.");

    for (const code of ["TOKEN_EXPIRED", "SESSION_REVOKED", "INVALID_TOKEN"]) {
      fixture.invalidate((await getCookie(page, origin)).value, code);
      await nav(page, "Profile");
      await heading(page, "Welcome back");
      await page.getByText(code === "TOKEN_EXPIRED" ? expiredMessage : sessionMessage, { exact: true }).waitFor();
      await fillLogin(page);
      await button(page, "Log in").click();
      await heading(page, "Discover People");
    }
    console.log("Expired, revoked, and invalid sessions redirected to login with appropriate notices.");

    await nav(page, "Profile");
    await page.getByText("Ready to meet people.", { exact: true }).waitFor();
    await page.evaluate(() => {
      const originalFetch = window.fetch;
      const abort = AbortController.prototype.abort;
      let staleSignal;
      // Keep just this old request alive to verify the generation check without relying on abort.
      AbortController.prototype.abort = function (...args) {
        if (this.signal !== staleSignal) abort.apply(this, args);
      };
      window.fetch = async (input, options) => {
        if (input !== "/api/users" || staleSignal) return originalFetch(input, options);
        staleSignal = options.signal;
        const response = await originalFetch(input, options);
        const readJson = response.json.bind(response);
        response.json = async () => {
          const json = await readJson();
          window.staleResponseRead = true;
          return json;
        };
        return response;
      };
    });
    const captured = Promise.withResolvers();
    await page.route("**/api/users", (route) => captured.resolve(route), { times: 1 });
    const requestStarted = page.waitForRequest(`${origin}/api/users`);
    await nav(page, "People");
    await requestStarted;
    const stale = await captured.promise;
    await nav(page, "Profile");
    await button(page, "Log Out").click();
    await heading(page, "Meet people. Do things together.");
    await page.getByRole("link", { name: "Login", exact: true }).click();
    await fillLogin(page);
    await button(page, "Log in").click();
    await heading(page, "Discover People");
    const oldResponse = page.waitForResponse((response) => response.url() === `${origin}/api/users` && response.status() === 401);
    await stale.fulfill({ status: 401, json: { error: { code: "TOKEN_EXPIRED", message: "Expired" } } });
    await (await oldResponse).finished();
    await page.waitForFunction(() => window.staleResponseRead);
    await nav(page, "Profile");
    await page.getByText("Ready to meet people.", { exact: true }).waitFor();
    console.log("A delayed protected 401 could not invalidate a newer session for the same account.");

    await button(page, "Log Out").click();
    await heading(page, "Meet people. Do things together.");
    await page.getByRole("link", { name: "Login", exact: true }).click();
    const restores = () => fixture.requests.filter(({ pathname }) => pathname === "/api/users/me").length;
    const before = restores();
    await page.route("**/api/auth/login", async (route) => {
      // Simulate a connection lost after a server committed authentication and the cookie arrived.
      await page.context().addCookies([{
        name: cookieName, value: fixture.issueCookieForReturningUser(),
        url: origin, httpOnly: true, sameSite: "Strict",
      }]);
      await route.abort();
    }, { times: 1 });
    await fillLogin(page);
    await button(page, "Log in").click();
    await heading(page, "Discover People");
    assert.ok(restores() > before);
    console.log("An uncertain login revalidated the session without retrying the mutation.");

    await nav(page, "Profile");
    const lastCookie = await getCookie(page, origin);
    await page.route("**/api/auth/logout", (route) => {
      // The server revoked this session, but the browser never received the cookie-clearing response.
      fixture.invalidate(lastCookie.value, "SESSION_REVOKED");
      return route.abort();
    }, { times: 1 });
    await button(page, "Log Out").click();
    await heading(page, "Meet people. Do things together.");
    assert.equal((await getCookie(page, origin)).value, lastCookie.value);
    const focusCheck = page.waitForResponse((response) => (
      response.url() === `${origin}/api/users/me` && response.status() === 401
    ));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await (await focusCheck).finished();
    await assert.rejects(page.waitForURL("**/login", { timeout: 500 }), { name: "TimeoutError" });
    await heading(page, "Meet people. Do things together.");
    assert.ok(fixture.requests.every(({ mock, bearer }) => mock === undefined && bearer === undefined));
    console.log("A confirmed logout survived subsequent checks with the old revoked cookie.");
  } finally {
    await browser?.close();
    await fixture.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
