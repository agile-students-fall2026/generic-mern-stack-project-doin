import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { Agent, get } from "node:http";
import { mock } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../src/app.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import Event from "../src/models/Event.js";
import User from "../src/models/User.js";
import { mockOnboardingDatabase } from "./helpers/onboardingDb.js";

const origin = "https://doin.example.test";
const config = { nodeEnv: "production", allowedOrigins: [origin], jwtSecret: Buffer.alloc(32, 1) };
const registration = {
  name: "Error Contract",
  email: "error-contract@example.test",
  password: "SyntheticBodyPassword1!",
};
const internalError = { error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected server error occurred." } };

describe("[Alpartun] Production API errors", () => {
  let app;
  let stderr;
  let database;

  beforeEach(() => {
    app = createApp({ config });
    stderr = mock.method(console, "error", () => {});
    database = mockOnboardingDatabase();
  });

  afterEach(() => {
    database.restore();
    mock.restoreAll();
  });

  function register(target = app) {
    return request(target).post("/api/auth/register").set("Origin", origin);
  }

  async function registerSession() {
    const response = await register().send(registration).expect(201);
    // Supertest uses loopback HTTP. Attach the signed production cookie explicitly.
    return response.headers["set-cookie"][0].split(";", 1)[0];
  }

  async function expectError(response, status, code, message) {
    await response.expect(status, { error: { code, message } }).expect("Content-Type", /application\/json/);
  }

  function expectDiagnostic(fields, excluded = []) {
    assert.equal(stderr.mock.callCount(), 1);
    const [line, ...extra] = stderr.mock.calls[0].arguments;
    assert.equal(extra.length, 0);
    const { timestamp, ...entry } = JSON.parse(line);
    assert.equal(new Date(timestamp).toISOString(), timestamp);
    assert.deepEqual(entry, { event: "api_error", ...fields });
    for (const secret of excluded) assert.ok(!line.includes(secret));
  }

  async function listen(fixture) {
    const server = fixture.listen(0, "127.0.0.1");
    await once(server, "listening");
    return server;
  }

  function getResponse(server, path, agent) {
    const req = get({ host: "127.0.0.1", port: server.address().port, path, agent,
      signal: AbortSignal.timeout(3000) });
    return once(req, "response").then(([res]) => ({ req, res }));
  }

  async function readBody(response) {
    let body = "";
    for await (const chunk of response.setEncoding("utf8")) body += chunk;
    return body;
  }

  it("keeps precise parser and body errors without logging them", async () => {
    await expectError(register().type("json").send('{"password":"malformed",'), 400,
      "INVALID_JSON", "The request body must contain valid JSON.");
    await expectError(register().send({ name: 42 }), 400, "VALIDATION_ERROR", "Please enter your full name.");
    await expectError(register().send({ name: "A".repeat(103_000) }), 413,
      "PAYLOAD_TOO_LARGE", "The request body is too large.");
    await expectError(register().type("text").send("unsupported"), 415,
      "UNSUPPORTED_MEDIA_TYPE", "The request body must use application/json.");
    await expectError(register().set("Content-Encoding", "unsupported").send(registration), 415,
      "UNSUPPORTED_MEDIA_TYPE", "The request body encoding is not supported.");
    assert.equal(stderr.mock.callCount(), 0);
    assert.equal(database.users.size, 0);
  });

  it("preserves trusted origins, credentials, authorization, and missing resource errors without logging them", async () => {
    const cookie = await registerSession();
    const { body: otherUser } = await register().send({ ...registration, email: "other@example.test" }).expect(201);
    await expectError(register().set("Origin", "https://elsewhere.example.test").send(registration), 403,
      "INVALID_ORIGIN", "The request origin is not trusted.");
    await expectError(request(app).post("/api/auth/login").set("Origin", origin)
      .send({ email: registration.email, password: "IncorrectPassword1!" }), 401,
      "INVALID_CREDENTIALS", "Email or password is incorrect.");
    await expectError(request(app).get("/api/users/me"), 401, "AUTH_REQUIRED", "Sign in to continue.");
    await expectError(request(app).patch(`/api/users/${otherUser.id}`).set("Origin", origin).set("Cookie", cookie)
      .send({ name: "Other Name" }), 403, "FORBIDDEN", "You can only update your own profile.");
    mock.method(Event, "findById", async () => null);
    await expectError(request(app).get("/api/events/event-missing").set("Cookie", cookie), 404,
      "NOT_FOUND", "Event not found.");
    await expectError(request(app).get("/api/missing"), 404, "NOT_FOUND", "The requested resource was not found.");
    assert.equal(stderr.mock.callCount(), 0);
  });

  it("preserves the known duplicate email response without logging the MongoDB error", async () => {
    mock.method(User, "create", async () => {
      throw new mongoose.mongo.MongoServerError({ message: "SyntheticDuplicateDetail", code: 11000, keyPattern: { email: 1 } });
    });
    await expectError(register().send(registration), 409,
      "DUPLICATE_EMAIL", "An account already uses this email address.");
    assert.equal(stderr.mock.callCount(), 0);
  });

  it("logs only safe fields for an unexpected MongoDB error", async () => {
    const uri = "mongodb://synthetic:DatabasePassword@example.test/example";
    const error = new mongoose.mongo.MongoServerError({ message: uri, code: 91 });
    error.keyValue = { hash: "SyntheticDatabaseHash" };
    mock.method(User, "create", async () => { throw error; });

    await request(app).post("/api/auth/register?query=SyntheticQuerySecret").set("Origin", origin)
      .set("Authorization", "Bearer SyntheticAuthSecret").set("Cookie", "other=SyntheticCookieSecret")
      .send(registration).expect(500, internalError).expect("Content-Type", /application\/json/);
    expectDiagnostic({ method: "POST", area: "auth", route: "/register", status: 500,
      classification: "database_error", headersSent: false },
    [uri, "SyntheticDatabaseHash", "SyntheticQuerySecret", "SyntheticAuthSecret", "SyntheticCookieSecret", registration.password]);
  });

  it("logs the route template and controlled status for an unexpected application exception", async () => {
    const cookie = await registerSession();
    const error = Object.assign(new Error("SyntheticApplicationSecret"), {
      status: 503,
      type: "entity.parse.failed",
      code: "SyntheticErrorCode",
      stack: "SyntheticStackSecret",
    });
    mock.method(Event, "findById", async () => { throw error; });

    await request(app).get("/api/events/event-SyntheticPathSecret?query=SyntheticQuerySecret").set("Cookie", cookie)
      .expect(503, internalError);
    expectDiagnostic({ method: "GET", area: "events", route: "/:eventId", status: 503,
      classification: "unexpected_error", headersSent: false },
    ["SyntheticApplicationSecret", "SyntheticErrorCode", "SyntheticStackSecret", "SyntheticPathSecret", "SyntheticQuerySecret", cookie]);
  });

  it("closes an incomplete response without delegating its raw error to Express", async () => {
    const fixture = express();
    fixture.set("env", "production");
    fixture.locals.authConfig = config;
    const failure = Promise.withResolvers();
    fixture.get("/api/events/:eventId", async (_req, res) => {
      res.write("Partial response");
      await failure.promise;
      throw new Error("SyntheticStreamSecret");
    });
    fixture.get("/api/health", (_req, res) => res.end("ok"));
    fixture.use(errorHandler);

    const server = await listen(fixture);
    try {
      const { res } = await getResponse(server, "/api/events/SyntheticPathSecret", false);
      const reset = once(res, "error");
      const disconnected = once(res.socket, "close");
      const [bytes] = await once(res, "data");
      assert.equal(bytes.toString(), "Partial response");
      const { res: health } = await getResponse(server, "/api/health", false);
      assert.notEqual(health.socket, res.socket);
      assert.equal(health.statusCode, 200);
      assert.equal(await readBody(health), "ok");
      assert.equal(res.destroyed, false);

      failure.resolve();
      const [[error]] = await Promise.all([reset, disconnected]);
      assert.equal(error.code, "ECONNRESET");
      assert.equal(res.complete, false);
    } finally {
      failure.resolve();
      server.close();
      server.closeAllConnections();
    }
    expectDiagnostic({ method: "GET", area: "events", route: "/api/events/:eventId", status: 500,
      classification: "unexpected_error", headersSent: true }, ["SyntheticStreamSecret", "SyntheticPathSecret"]);
  });

  it("preserves a response that ended before a late exception", async () => {
    const fixture = express();
    fixture.locals.authConfig = config;
    fixture.get("/api/health", (_req, res) => res.json({ status: "ok" }));
    fixture.get("/api/health/late", (_req, res) => {
      res.json({ status: "ok" });
      throw new Error("SyntheticLateError");
    });
    fixture.use(errorHandler);

    const server = await listen(fixture);
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    try {
      const { req, res } = await getResponse(server, "/api/health/late", agent);
      assert.equal(res.statusCode, 200);
      assert.deepEqual(JSON.parse(await readBody(res)), { status: "ok" });
      assert.equal(res.complete, true);
      const followup = await getResponse(server, "/api/health", agent);
      assert.equal(followup.req.reusedSocket, true);
      assert.equal(followup.req.socket, req.socket);
      assert.equal(followup.res.statusCode, 200);
      assert.deepEqual(JSON.parse(await readBody(followup.res)), { status: "ok" });
    } finally {
      agent.destroy();
      server.close();
    }
    expectDiagnostic({ method: "GET", area: "health", route: "/api/health/late", status: 500,
      classification: "unexpected_error", headersSent: true }, ["SyntheticLateError"]);
  });

  for (const resumeStderr of [true, false]) {
    it(resumeStderr ? "flushes the failed shutdown diagnostic when stderr becomes writable"
      : "exits with failure when stderr stays backpressured", async () => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", `
        import dotenv from "dotenv";
        import mongoose from "mongoose";
        import ConnectionRequest from "./src/models/ConnectionRequest.js";
        import User from "./src/models/User.js";
        dotenv.config = () => ({});
        mongoose.connect = async () => {};
        User.init = ConnectionRequest.init = async () => {};
        mongoose.disconnect = async () => {
          process.send({ backpressured: !process.stderr.write("x".repeat(4 * 1024 * 1024)) });
          throw new Error("SyntheticDisconnectSecret");
        };
        await import("./src/server.js");
      `], {
        cwd: new URL("../", import.meta.url),
        env: { NODE_ENV: "production", PORT: "0", APP_ALLOWED_ORIGINS: origin,
          MONGODB_URI: "mongodb://127.0.0.1/doin_fixture", JWT_SECRET: config.jwtSecret.toString("hex") },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      });
      const options = { signal: AbortSignal.timeout(4000) };
      try {
        const [startup] = await once(child.stdout, "data", options);
        assert.match(startup.toString(), /Doin API listening on port \d+/);
        const queued = once(child, "message", options);
        const exited = once(child, "exit", options);
        child.kill("SIGTERM");
        const readDiagnostic = queued.then(async ([message]) => {
          assert.deepEqual(message, { backpressured: true });
          if (resumeStderr) {
            await delay(50);
            return readBody(child.stderr);
          }
        });
        const [result, output] = await Promise.all([exited, readDiagnostic]);
        assert.deepEqual(result, [1, null]);
        if (resumeStderr) {
          assert.equal(output.slice(4 * 1024 * 1024), "Unable to shut down Doin: Database disconnect failed.\n");
        }
      } finally {
        child.kill("SIGKILL");
        child.stderr.destroy();
      }
    });
  }

  it("returns the sanitized response even if the log sink throws", async () => {
    mock.method(User, "create", async () => { throw new Error("SyntheticApplicationSecret"); });
    stderr.mock.mockImplementation(() => { throw new Error("SyntheticLogSinkFailure"); });

    await register().send(registration).expect(500, internalError);
    assert.equal(stderr.mock.callCount(), 1);
  });

  it("keeps production diagnostics scoped to API requests in production mode", async () => {
    mock.method(User, "create", async () => { throw new Error("SyntheticApplicationSecret"); });
    await register(createApp({ config: { ...config, nodeEnv: "test" } })).send(registration).expect(500, internalError);

    const fixture = express();
    fixture.locals.authConfig = config;
    fixture.get("/apiary", () => { throw new Error("SyntheticOtherError"); });
    fixture.use(errorHandler);
    await request(fixture).get("/apiary").expect(500, internalError);
    assert.equal(stderr.mock.callCount(), 0);
  });
});
