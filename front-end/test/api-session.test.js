import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceAuthGeneration, getEvents, listenForSessionFailures } from "../src/api.js";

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
