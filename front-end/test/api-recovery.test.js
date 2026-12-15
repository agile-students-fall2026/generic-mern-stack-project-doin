
import test from "node:test";
import assert from "node:assert/strict";

import {
  getUserById,
  createEvent
} from "../src/api.js";

test("[Maurice] Failed reads can be retried safely", async (t) => {
  let attempts = 0;

  t.mock.method(globalThis, "fetch", async () => {
    attempts++;

    if (attempts === 1) {
      throw new TypeError("Network failure");
    }

    return Response.json({
      id: "user-alex",
      name: "Alex Morgan"
    });
  });

  await assert.rejects(
    () => getUserById("user-alex"),
    /Check your connection and try again/
  );

  assert.equal(attempts, 1);

  // Explicitly retry the read.
  const profile = await getUserById("user-alex");

  assert.equal(profile.name, "Alex Morgan");
  assert.equal(attempts, 2);
});

test("[Maurice] Failed writes are never automatically repeated", async (t) => {
  let attempts = 0;

  t.mock.method(globalThis, "fetch", async () => {
    attempts++;

    throw new TypeError("Response lost");
  });

  await assert.rejects(
    () => createEvent({ title: "Test Event" }),
    /Check whether the action completed before trying again/
  );

  assert.equal(attempts, 1);
});

test("[Maurice] Temporary read failures preserve server messages", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    return Response.json({
      error: {
        code: "TEMPORARY",
        message: "Profile temporarily unavailable."
      }
    }, {
      status: 503
    });
  });

  await assert.rejects(
    () => getUserById("user-alex"),
    (error) => {
      assert.equal(error.status, 503);
      assert.equal(error.code, "TEMPORARY");
      assert.equal(
        error.message,
        "Profile temporarily unavailable."
      );

      return true;
    }
  );
});

test("[Maurice] Server write failures warn about uncertain outcomes", async (t) => {
  let attempts = 0;

  t.mock.method(globalThis, "fetch", async () => {
    attempts++;

    return Response.json({
      error: {
        code: "TEMPORARY",
        message: "Event service unavailable."
      }
    }, {
      status: 503
    });
  });

  await assert.rejects(
    () => createEvent({ title: "Test Event" }),
    /Check whether the action completed before trying again/
  );

  assert.equal(attempts, 1);
});

test("[Maurice] Unreadable write responses are not treated as success", async (t) => {
  let attempts = 0;

  t.mock.method(globalThis, "fetch", async () => {
    attempts++;

    return new Response("Invalid response", {
      status: 201
    });
  });

  await assert.rejects(
    () => createEvent({ title: "Test Event" }),
    /Couldn't confirm whether the request succeeded/
  );

  assert.equal(attempts, 1);
});

test("[Maurice] Cancelled requests preserve abort errors", async (t) => {
  const controller = new AbortController();

  controller.abort();

  t.mock.method(globalThis, "fetch", async () => {
    throw new DOMException("Aborted", "AbortError");
  });

  await assert.rejects(
    () => getUserById("user-alex", controller.signal),
    { name: "AbortError" }
  );
});
