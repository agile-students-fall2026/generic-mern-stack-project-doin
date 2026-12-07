const { randomBytes, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { createServer } = require("node:http");
const path = require("node:path");
const { mock } = require("node:test");
const { pathToFileURL } = require("node:url");

async function startLegacyBrowserServer(repo, clientDirectory) {
  const load = (file) => import(pathToFileURL(path.join(repo, "back-end/src", file)));
  const [
    { createApp }, { store }, { default: User }, { default: Session },
    { checkSession, readSessionToken }, { SESSION_LIFETIME_SECONDS, signSessionToken },
  ] = await Promise.all([
    load("app.js"), load("data/store.js"), load("models/User.js"), load("models/Session.js"),
    load("shared/sessions.js"), load("shared/jwt.js"),
  ]);
  const sessions = new Map();
  const seededActors = new Set();
  const jwtSecret = randomBytes(32);
  const sameUsername = (left, right) => left?.toLowerCase() === right?.toLowerCase();

  function projectUser(user, projection) {
    if (!user) return null;
    const { id, ...fields } = user;
    const record = { _id: id, ...fields };
    if (seededActors.has(id) && !record.credentials) {
      record.credentials = { salt: "0".repeat(32), hash: "0".repeat(128) };
    }
    return structuredClone(Object.fromEntries(
      Object.entries(record).filter(([key]) => projection?.[key] !== 0),
    ));
  }

  // Use the same isolated records for MongoDB-backed onboarding and the legacy features.
  mock.method(User.collection, "insertOne", async ({ _id, ...fields }) => {
    if (store.users.some((user) => user.email === fields.email)) {
      throw Object.assign(new Error("Duplicate email"), { code: 11000, keyPattern: { email: 1 } });
    }
    store.users.push({ id: _id, ...structuredClone(fields) });
    return { insertedId: _id };
  });
  mock.method(User.collection, "findOne", async (filter, { projection } = {}) => {
    const user = store.users.find((record) => {
      if (filter._id !== undefined) return record.id === filter._id;
      if (filter.username !== undefined) return sameUsername(record.username, filter.username);
      return record.email === filter.email;
    });
    return projectUser(user, projection);
  });
  function saveUser(user, { $set, $inc }) {
    if (!user) return { matchedCount: 0 };
    if ($set) {
      const { interests, ...fields } = $set;
      if (fields.username && store.users.some((other) => other.id !== user.id && sameUsername(other.username, fields.username))) {
        throw Object.assign(new Error("Duplicate username"), { code: 11000, keyPattern: { username: 1 } });
      }
      Object.assign(user, fields);
      if (interests) user.interests = [...interests];
    }
    if ($inc?.__v) user.__v = (user.__v ?? 0) + $inc.__v;
    return { matchedCount: 1, modifiedCount: 1 };
  }
  mock.method(User.collection, "updateOne", async ({ _id }, update) => (
    saveUser(store.users.find(({ id }) => id === _id), update)
  ));
  mock.method(User.collection, "findOneAndUpdate", async ({ _id }, update, options) => {
    const user = store.users.find(({ id }) => id === _id);
    const previous = projectUser(user, options.projection);
    saveUser(user, update);
    return options.returnDocument === "after" ? projectUser(user, options.projection) : previous;
  });
  mock.method(Session.collection, "insertOne", async (record) => {
    sessions.set(record._id, structuredClone(record));
    return { insertedId: record._id };
  });
  mock.method(Session.collection, "findOne", async ({ _id, userId }) => {
    const record = sessions.get(_id);
    return record?.userId === userId ? structuredClone(record) : null;
  });
  mock.method(Session.collection, "updateOne", async (filter, { $set }) => {
    const record = sessions.get(filter._id);
    if (record?.userId !== filter.userId || record.revokedAt !== filter.revokedAt
      || +record.expiresAt !== +filter.expiresAt.$eq || record.expiresAt <= filter.expiresAt.$gt) {
      return { matchedCount: 0 };
    }
    Object.assign(record, $set);
    return { matchedCount: 1, modifiedCount: 1 };
  });
  mock.method(Session.db, "transaction", async (work) => work({}));

  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const app = createApp({ clientDirectory, config: { nodeEnv: "test", allowedOrigins: [origin], jwtSecret } });
  server.on("request", async (req, res) => {
    // Test-only bridge for feature suites while those routes still use mock identity.
    if (req.url.startsWith("/api/") && !req.headers["mock-user-id"]) {
      const { claims } = readSessionToken({ app, headers: req.headers });
      if (claims && await checkSession(claims) === null) req.headers["mock-user-id"] = claims.sub;
    }
    app(req, res);
  });
  server.once("close", () => mock.restoreAll());

  async function signInAs(context, userId) {
    if (!store.users.some(({ id }) => id === userId)) throw new Error("Unknown browser fixture user");
    seededActors.add(userId);
    const sessionId = randomUUID();
    const issuedAt = Math.floor(Date.now() / 1000);
    const exp = issuedAt + SESSION_LIFETIME_SECONDS;
    sessions.set(sessionId, { _id: sessionId, userId, expiresAt: new Date(exp * 1000), revokedAt: null });
    await context.addCookies([{
      name: "doin_session",
      value: signSessionToken({ userId, sessionId, issuedAt }, jwtSecret),
      url: origin,
      expires: exp,
      httpOnly: true,
      sameSite: "Strict",
    }]);
  }

  return { server, origin, signInAs };
}

module.exports = { startLegacyBrowserServer };
