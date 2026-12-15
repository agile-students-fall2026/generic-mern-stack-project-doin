const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { createServer } = require("node:http");
const { createRequire } = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

async function startBrowserServer(repo, clientDirectory) {
  const backend = path.join(repo, "back-end");
  const load = (file) => import(pathToFileURL(path.join(backend, file)));
  const mongoose = createRequire(path.join(backend, "package.json"))("mongoose");
  const [
    { createApp }, { getTestDatabaseConfig },
    { getUserFixtures, getConnectionRequestFixtures },
    { getFutureEventFixtures },
    { SESSION_LIFETIME_SECONDS, signSessionToken },
  ] = await Promise.all([
    load("src/app.js"), load("test/helpers/database.js"),
    load("src/data/databaseFixtures.js"), load("test/helpers/fixtures.js"), load("src/shared/jwt.js"),
  ]);

  const { uri, databaseName } = getTestDatabaseConfig();
  assert.equal(mongoose.connection.readyState, 0, "Browser tests require a fresh database connection");
  const { User, Session, Event, ConnectionRequest } = mongoose.models;
  const namespace = `browser_${randomUUID().replaceAll("-", "")}_`;
  const collectionNames = new Map(Object.values(mongoose.models).map(({ collection }) => [
    collection.name, namespace + collection.name,
  ]));
  const disposableNames = new Set(collectionNames.values());
  const server = createServer();
  const jwtSecret = randomBytes(32);
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  let database;

  async function close() {
    try {
      if (server.listening) await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
      if (database) {
        for (const name of disposableNames) {
          try {
            await database.dropCollection(name);
          } catch (error) {
            if (error.code !== 26) throw error;
          }
        }
        const remaining = await database.listCollections({}, { nameOnly: true }).toArray();
        assert(!remaining.some(({ name }) => disposableNames.has(name)), "Temporary browser collections were not removed");
      }
    } finally {
      if (mongoose.connection.getClient() === client) await mongoose.connection.close();
      else await client.close();
    }
  }

  try {
    try {
      await client.connect();
    } catch {
      throw new Error("Could not connect to the browser test database");
    }
    const baseDatabase = client.db(databaseName);
    const { authInfo: { authenticatedUserRoles: roles } } = await baseDatabase.command({ connectionStatus: 1 });
    assert(roles.some(({ db, role }) => db === databaseName && role === "readWrite") &&
      roles.every(({ db, role }) => db === databaseName && ["read", "readWrite"].includes(role)),
    "Browser tests require credentials restricted to the configured test database");
    const existing = await baseDatabase.listCollections({}, { nameOnly: true }).toArray();
    assert(!existing.some(({ name }) => disposableNames.has(name)), "Browser collection names already exist");
    database = baseDatabase;

    // Bind the app to disposable collections on the verified client before models initialize.
    const scoped = client.db(databaseName);
    const resolveName = (name) => {
      assert(collectionNames.has(name), `Unknown browser test collection: ${name}`);
      return collectionNames.get(name);
    };
    scoped.collection = (name, options) => database.collection(resolveName(name), options);
    scoped.createCollection = (name, options) => database.createCollection(resolveName(name), options);
    client.db = (name = databaseName) => {
      assert.equal(name, databaseName, "Browser tests may only use the verified test database");
      return scoped;
    };
    mongoose.connection.setClient(client);
    const indexes = await Promise.allSettled(Object.values(mongoose.models).map((model) => model.init()));
    for (const result of indexes) if (result.status === "rejected") throw result.reason;

    await User.insertMany(getUserFixtures().map((user) => ({
      ...user, credentials: { salt: randomBytes(16).toString("hex"), hash: randomBytes(64).toString("hex") },
    })));
    await Event.insertMany(getFutureEventFixtures());
    await ConnectionRequest.insertMany(getConnectionRequestFixtures());

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const app = createApp({ clientDirectory, config: { nodeEnv: "test", allowedOrigins: [origin], jwtSecret } });
    server.on("request", app);

    async function fixtureSession(userId) {
      assert(await User.exists({ _id: userId }), `Unknown browser fixture user: ${userId}`);
      const sessionId = randomUUID();
      const issuedAt = Math.floor(Date.now() / 1000);
      const expires = issuedAt + SESSION_LIFETIME_SECONDS;
      await Session.create({ _id: sessionId, userId, createdAt: new Date(issuedAt * 1000), expiresAt: new Date(expires * 1000) });
      return { value: signSessionToken({ userId, sessionId, issuedAt }, jwtSecret), expires };
    }

    return {
      origin,
      close,
      async signInAs(context, userId) {
        const session = await fixtureSession(userId);
        await context.addCookies([{ name: "doin_session", url: origin, httpOnly: true, sameSite: "Strict", ...session }]);
      },
      async requestHeaders(userId) {
        if (!userId) return { Origin: origin };
        const session = await fixtureSession(userId);
        return { Origin: origin, Cookie: `doin_session=${session.value}` };
      },
      async setLegacyEventTimezone(eventId) {
        const result = await Event.collection.updateOne({ _id: eventId }, { $set: { timezone: "GMT" } });
        assert.equal(result.matchedCount, 1, "Legacy timezone fixture event was not found");
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

module.exports = { startBrowserServer };
