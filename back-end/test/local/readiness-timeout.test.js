// Run explicitly with MONGOD_BINARY pointing to a local MongoDB 8 mongod.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import request from "supertest";
import { createTestApp } from "../helpers/http.js";

describe("[Alpartun] Readiness with the MongoDB driver", function () {
  this.timeout(30000);

  it("bounds a stalled ping, keeps health live, and recovers with a scoped database user", async () => {
    const binary = process.env.MONGOD_BINARY;
    assert.ok(binary && path.isAbsolute(binary), "Set MONGOD_BINARY to an absolute local mongod path");

    const dbpath = await mkdtemp(path.join(tmpdir(), "doin-readiness-"));
    // The private socket belongs to this fixture from the first connection.
    const socket = path.join(dbpath, "mongod.sock");
    const mongod = spawn(binary, [
      "--bind_ip", socket, "--unixSocketPrefix", dbpath, "--dbpath", dbpath, "--auth",
      "--setParameter", "enableTestCommands=1", "--logpath", path.join(dbpath, "mongod.log"),
    ], { stdio: "ignore" });
    const closed = new Promise((resolve) => mongod.once("close", resolve));
    const address = encodeURIComponent(socket);
    let bootstrap;
    let admin;
    let interrupted = false;
    const interrupt = () => {
      interrupted = true;
      mongod.kill("SIGTERM");
    };
    process.on("SIGINT", interrupt);
    process.on("SIGTERM", interrupt);
    try {
      await once(mongod, "spawn");
      bootstrap = new mongoose.mongo.MongoClient(`mongodb://${address}/admin`, {
        serverSelectionTimeoutMS: 8000,
      });
      await bootstrap.connect();
      assert.ok(!interrupted && mongod.exitCode === null && mongod.signalCode === null,
        "MongoDB fixture stopped before bootstrap");
      const adminPassword = randomBytes(24).toString("hex");
      const appPassword = randomBytes(24).toString("hex");
      await bootstrap.db().command({ createUser: "test_admin", pwd: adminPassword, roles: ["root"] });
      await bootstrap.close();

      admin = new mongoose.mongo.MongoClient(`mongodb://test_admin:${adminPassword}@${address}/admin`);
      const appDb = "doin_test_readiness";
      await admin.db(appDb).command({ createUser: "readiness_app", pwd: appPassword, roles: ["readWrite"] });
      const appName = "doin-readiness-regression";
      await mongoose.connect(`mongodb://readiness_app:${appPassword}@${address}/${appDb}`, { appName });
      const { authInfo } = await mongoose.connection.db.command({ connectionStatus: 1 });
      assert.deepEqual(authInfo.authenticatedUserRoles, [{ role: "readWrite", db: appDb }]);

      const app = request(createTestApp());
      const assertReady = async () => {
        await app.get("/api/ready").expect("Cache-Control", "no-store").expect(200, { status: "ready" });
      };
      await assertReady();
      const { count } = await admin.db().command({
        configureFailPoint: "failCommand",
        mode: { times: 1 },
        data: { failCommands: ["ping"], appName, blockConnection: true, blockTimeMS: 4000 },
      });
      const start = performance.now();
      await Promise.all([
        app.get("/api/ready").timeout(5500).then((response) => {
          const elapsed = performance.now() - start;
          assert.equal(response.status, 503, `Stalled ping returned HTTP ${response.status} after ${Math.round(elapsed)} ms`);
          assert.deepEqual(response.body, { status: "not ready" });
          assert.equal(response.headers["cache-control"], "no-store");
          assert.ok(elapsed >= 1200 && elapsed < 3000, `Readiness responded after ${Math.round(elapsed)} ms`);
        }),
        (async () => {
          await admin.db().command({ waitForFailPoint: "failCommand", timesEntered: count + 1, maxTimeMS: 2000 });
          await app.get("/api/health").timeout(1000).expect(200, { status: "ok" });
        })(),
      ]);
      await assertReady();
    } finally {
      try {
        await mongoose.disconnect();
        await admin?.close();
        await bootstrap?.close();
      } finally {
        try {
          mongod.kill("SIGTERM");
          await closed;
          await rm(dbpath, { recursive: true, force: true });
        } finally {
          process.off("SIGINT", interrupt);
          process.off("SIGTERM", interrupt);
        }
      }
    }
    assert.ok(!interrupted, "MongoDB fixture was interrupted");
  });
});
