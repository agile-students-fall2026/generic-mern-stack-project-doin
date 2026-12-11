import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceAuthGeneration, getEvents, listenForSessionFailures, logIn, registerAccount } from "../src/api.js";

test("a protected 401 only ends the session generation that started the request", async (t) => {
  const responses = [];
  t.mock.method(globalThis, "fetch", () => new Promise((resolve) => responses.push(resolve)));
  const sessionFailures = [];
  t.after(listenForSessionFailures((error) => sessionFailures.push(error.code)));

  const oldRequest = getEvents();
  advanceAuthGeneration();
  const currentRequest = getEvents();

  responses[0](Response.json({ error: { code: "TOKEN_EXPIRED" } }, { status: 401 }));
  responses[1](Response.json({ error: { code: "SESSION_REVOKED" } }, { status: 401 }));
  await Promise.all([assert.rejects(oldRequest, { status: 401 }), assert.rejects(currentRequest, { status: 401 })]);
  assert.deepEqual(sessionFailures, ["SESSION_REVOKED"]);
});

test("login and registration expose rate-limit feedback without reporting a session failure", async (t) => {
  const messages = new Map([
    ["/api/auth/login", "Too many sign-in attempts. Please try again later."],
    ["/api/auth/register", "Too many registration attempts. Please try again later."],
  ]);
  t.mock.method(globalThis, "fetch", async (path) => Response.json({
    error: { code: "RATE_LIMITED", message: messages.get(path) },
  }, { status: 429 }));
  t.after(listenForSessionFailures(() => assert.fail("429 should not end a session")));

  await assert.rejects(logIn({}), {
    status: 429, code: "RATE_LIMITED", message: messages.get("/api/auth/login"),
  });
  await assert.rejects(registerAccount({}), {
    status: 429, code: "RATE_LIMITED", message: messages.get("/api/auth/register"),
  });
});
