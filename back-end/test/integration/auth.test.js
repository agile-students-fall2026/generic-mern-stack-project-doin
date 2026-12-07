import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { mock } from "node:test";
import { expect } from "chai";
import request from "supertest";
import Session from "../../src/models/Session.js";
import User from "../../src/models/User.js";
import { signSessionToken, verifySessionToken } from "../../src/shared/jwt.js";
import { authenticateRequest, createTestSession, getTestAuthConfig } from "../helpers/auth.js";
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from "../helpers/database.js";
import { createIntegrationApp } from "../helpers/integrationApp.js";

describe("[Alpartun] Authentication Integration", function () {
  this.timeout(30000);

  const registration = { name: "  Test Member  ", email: "  MEMBER@example.test  ", password: " Strong123! " };
  const credentials = { email: "member@example.test", password: registration.password };
  let app;
  let connection;

  before(async () => {
    connection = await connectTestDatabase();
    await Promise.all([User.init(), Session.init()]);
    app = createIntegrationApp();
  });

  beforeEach(clearTestDatabase);

  after(async () => {
    try {
      if (connection?.readyState === 1) await clearTestDatabase();
    } finally {
      await disconnectTestDatabase();
    }
  });

  function post(path, body, session = { cookie: "" }) {
    return authenticateRequest(request(app).post(path), session).send(body);
  }

  function me(session) {
    return authenticateRequest(request(app).get("/api/users/me"), session);
  }

  function readSession(response) {
    const cookie = response.headers["set-cookie"][0].split(";")[0];
    const token = cookie.slice(cookie.indexOf("=") + 1);
    const claims = verifySessionToken(token, getTestAuthConfig().secret);
    return { cookie, sessionId: claims.jti, claims };
  }

  it("stores salted scrypt hashes and returns only public fields from registration, login and /me", async () => {
    const registered = await post("/api/auth/register", registration).expect(201);
    const publicUser = {
      id: registered.body.id,
      name: "Test Member",
      username: null,
      bio: "",
      location: "",
      imageUrl: "",
      interests: [],
      profileComplete: false,
    };
    expect(publicUser.id).to.be.a("string").and.not.be.empty;
    expect(registered.body).to.deep.equal(publicUser);
    const first = await User.findById(publicUser.id).select("+email +credentials").lean();
    expect(first.email).to.equal(credentials.email);
    expect(first).not.to.have.property("password");
    const { salt, hash } = first.credentials;
    expect(salt).to.match(/^[\da-f]{32}$/i);
    expect(hash).to.equal(scryptSync(registration.password, salt, 64).toString("hex"));

    const other = await post("/api/auth/register", { ...registration, email: "other@example.test" }).expect(201);
    const second = await User.findById(other.body.id).select("+credentials").lean();
    expect(second.credentials.salt).not.to.equal(salt);
    expect(second.credentials.hash).not.to.equal(hash);

    const loggedIn = await post("/api/auth/login", { ...credentials, email: registration.email }).expect(200);
    expect(loggedIn.body).to.deep.equal(publicUser);
    const session = readSession(loggedIn);
    const saved = await Session.findById(session.sessionId);
    expect(saved.userId).to.equal(publicUser.id);
    expect(saved.createdAt.getTime()).to.equal(session.claims.iat * 1000);
    expect(saved.expiresAt.getTime()).to.equal(session.claims.exp * 1000);
    expect((await me(session).expect(200).expect("Cache-Control", "no-store")).body).to.deep.equal(publicUser);
  });

  it("rejects invalid registration and login inputs before writing an account or session", async () => {
    for (const fields of [
      { name: undefined }, { name: 123 }, { email: undefined }, { email: "invalid" },
      { password: undefined }, { password: 123 }, { password: "Ab1!" },
      { password: "lowercase1!" }, { password: "NoNumber!" }, { password: "NoSymbol123" },
    ]) {
      const response = await post("/api/auth/register", { ...registration, ...fields }).expect(400);
      expect(response.body.error.code).to.equal("VALIDATION_ERROR");
    }
    for (const fields of [{ email: undefined }, { email: "invalid" }, { password: undefined }, { password: 123 }]) {
      const response = await post("/api/auth/login", { ...credentials, ...fields }).expect(400);
      expect(response.body.error.code).to.equal("VALIDATION_ERROR");
    }
    expect(await User.countDocuments()).to.equal(0);
    expect(await Session.countDocuments()).to.equal(0);
  });

  it("enforces normalized email uniqueness for concurrent registrations in MongoDB", async () => {
    const responses = await Promise.all([
      post("/api/auth/register", registration),
      post("/api/auth/register", { ...registration, email: credentials.email, name: "Other member" }),
    ]);
    expect(responses.map(({ status }) => status).sort()).to.deep.equal([201, 409]);
    const winner = responses.find(({ status }) => status === 201);
    const rejected = responses.find(({ status }) => status === 409);
    expect(rejected.body.error.code).to.equal("DUPLICATE_EMAIL");
    expect(rejected.headers).not.to.have.property("set-cookie");
    const users = await User.find().select("+email");
    expect(users).to.have.lengthOf(1);
    expect(users[0]).to.include({ id: winner.body.id, name: winner.body.name, email: credentials.email });
    expect(await Session.countDocuments()).to.equal(1);
  });

  it("gives the same error for an incorrect password and an unknown account without replacing the session", async () => {
    const registered = await post("/api/auth/register", registration).expect(201);
    const session = readSession(registered);
    const incorrect = await post("/api/auth/login", { ...credentials, password: credentials.password.trim() }, session)
      .expect(401);
    const unknown = await post("/api/auth/login", { ...credentials, email: "missing@example.test" }, session).expect(401);
    expect(incorrect.body.error.code).to.equal("INVALID_CREDENTIALS");
    expect(unknown.body).to.deep.equal(incorrect.body);
    expect(incorrect.headers).not.to.have.property("set-cookie");
    expect(unknown.headers).not.to.have.property("set-cookie");
    expect(await Session.countDocuments()).to.equal(1);
    await me(session).expect(200);
  });

  it("rejects missing, malformed, incorrectly signed and expired JWTs on /me", async () => {
    const registered = await post("/api/auth/register", registration).expect(201);
    const { id } = registered.body;
    const session = readSession(registered);
    const { cookieName, lifetime, secret } = getTestAuthConfig();
    const invalidSignature = signSessionToken({
      userId: id,
      sessionId: session.sessionId,
      issuedAt: session.claims.iat,
    }, randomBytes(32));
    const expired = signSessionToken({
      userId: id,
      sessionId: randomUUID(),
      issuedAt: Math.floor(Date.now() / 1000) - lifetime - 1,
    }, secret);

    const missing = await request(app).get("/api/users/me").set("Mock-User-Id", id).expect(401);
    expect(missing.body.error.code).to.equal("AUTH_REQUIRED");
    for (const [token, code] of [
      ["not-a-jwt", "INVALID_TOKEN"],
      [invalidSignature, "INVALID_TOKEN"],
      [expired, "TOKEN_EXPIRED"],
    ]) {
      const response = await me({ cookie: `${cookieName}=${token}` }).expect(401);
      expect(response.body.error.code).to.equal(code);
    }
    const valid = await me(session).set("Mock-User-Id", "another-user").expect(200);
    expect(valid.body.id).to.equal(id);
  });

  it("rejects a signed JWT when its expiration disagrees with the persisted session", async () => {
    const registered = await post("/api/auth/register", registration).expect(201);
    const session = readSession(registered);
    await Session.updateOne({ _id: session.sessionId }, {
      $set: { expiresAt: new Date((session.claims.exp - 1) * 1000) },
    });

    const response = await me(session).expect(401);
    expect(response.body.error.code).to.equal("INVALID_TOKEN");
  });

  it("commits session replacement and revokes only the presented session on logout", async () => {
    const registered = await post("/api/auth/register", registration).expect(201);
    const previous = readSession(registered);
    const independent = await createTestSession(Session, registered.body.id);

    const replacement = readSession(await post("/api/auth/login", credentials, previous).expect(200));
    expect(replacement.sessionId).not.to.equal(previous.sessionId);
    expect((await Session.findById(previous.sessionId)).revokedAt).to.be.instanceOf(Date);
    expect((await Session.findById(replacement.sessionId)).revokedAt).to.equal(null);
    expect((await me(previous).expect(401)).body.error.code).to.equal("SESSION_REVOKED");
    await me(replacement).expect(200);

    const logout = await post("/api/auth/logout", {}, replacement).expect(204);
    expect(logout.headers["set-cookie"][0]).to.match(/^doin_session=;/);
    expect((await Session.findById(replacement.sessionId)).revokedAt).to.be.instanceOf(Date);
    expect((await me(replacement).expect(401)).body.error.code).to.equal("SESSION_REVOKED");
    expect((await Session.findById(independent.sessionId)).revokedAt).to.equal(null);
    await me(independent).expect(200);
  });

  it("rolls back revocation when MongoDB rejects the replacement insert", async () => {
    const registered = await post("/api/auth/register", registration).expect(201);
    const previous = readSession(registered);
    const insertOne = Session.collection.insertOne.bind(Session.collection);
    let duplicateKeyCode;
    let revokedInsideTransaction;

    // Force a real MongoDB duplicate-key error inside the replacement transaction.
    const collision = mock.method(Session.collection, "insertOne", async (record, options) => {
      const transaction = options?.session;
      if (transaction?.inTransaction()) {
        const prior = await Session.findById(previous.sessionId).session(transaction);
        revokedInsideTransaction = prior.revokedAt;
      }
      try {
        return await insertOne({ ...record, _id: previous.sessionId }, options);
      } catch (error) {
        duplicateKeyCode = error.code;
        throw error;
      }
    });

    try {
      const response = await post("/api/auth/login", credentials, previous).expect(500);
      expect(response.body.error.code).to.equal("INTERNAL_SERVER_ERROR");
      expect(response.headers).not.to.have.property("set-cookie");
      expect(revokedInsideTransaction).to.be.instanceOf(Date);
      expect(duplicateKeyCode).to.equal(11000);
    } finally {
      collision.mock.restore();
    }

    expect(await Session.countDocuments({ userId: registered.body.id })).to.equal(1);
    expect((await Session.findById(previous.sessionId)).revokedAt).to.equal(null);
    await me(previous).expect(200);
  });
});
