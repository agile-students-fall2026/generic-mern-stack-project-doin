import { randomUUID } from "node:crypto";
import { expect } from "chai";
import { app, request } from "./helpers/http.js";
import ConnectionRequest from "../src/models/ConnectionRequest.js";
import Event from "../src/models/Event.js";
import Session from "../src/models/Session.js";
import User from "../src/models/User.js";
import { SESSION_LIFETIME_SECONDS, signSessionToken } from "../src/shared/jwt.js";

// Profile retrieval and updates against MongoDB (#171). The User model
// entry points are stubbed with in-memory documents, the same pattern
// the other MongoDB tests use, so the suite needs no running database.
// Sign-in follows the pattern the event route tests use: a session
// record plus a token signed with the test app secret, checked by
// the real session middleware before the route runs.
describe("[Alp] MongoDB profile retrieval and updates", function () {
  const originalFindById = User.findById;
  const originalFindOne = User.findOne;
  const originalSave = User.prototype.save;
  const originalFindSession = Session.findOne;
  const originalFindEvent = Event.find;
  const originalFindRequest = ConnectionRequest.find;

  let documents;
  let sessions;
  let usernameHolder;

  // Signs a user in the way the event route tests do: a session
  // record plus a token signed with the test app secret. The real
  // session middleware checks both before the route runs.
  function signIn(userId) {
    const sessionId = randomUUID();
    const issuedAt = Math.floor(Date.now() / 1000);
    sessions.set(sessionId, {
      _id: sessionId,
      userId,
      createdAt: new Date(issuedAt * 1000),
      expiresAt: new Date((issuedAt + SESSION_LIFETIME_SECONDS) * 1000),
      revokedAt: null,
    });
    const token = signSessionToken(
      { userId, sessionId, issuedAt },
      app.locals.authConfig.jwtSecret,
    );
    return `doin_session=${token}`;
  }

  function makeUser(overrides = {}) {
    return new User({
      _id: "user-alex",
      name: "Alex Morgan",
      email: "alex@example.com",
      username: "alexmorgan",
      bio: "I love exploring coffee shops and going on weekend hikes.",
      location: "New York, NY",
      imageUrl: "https://picsum.photos/seed/doin-alex/200/200",
      interests: ["Coffee", "Hiking"],
      profileComplete: true,
      credentials: { salt: "a".repeat(32), hash: "b".repeat(128) },
      ...overrides,
    });
  }

  beforeEach(function () {
    documents = new Map();
    sessions = new Map();
    usernameHolder = null;

    Session.findOne = async (filter) => {
      const record = sessions.get(filter._id);
      return record?.userId === filter.userId ? record : null;
    };
    // The session middleware reads the user through a select query
    // while the routes read the document itself, so the stub
    // answers both shapes.
    User.findById = (id) => {
      const user = documents.get(id) ?? null;
      const result = Promise.resolve(user);
      result.select = async () => user;
      return result;
    };
    User.findOne = () => ({
      collation: () => Promise.resolve(usernameHolder),
    });
    User.prototype.save = async function () {
      return this;
    };
    // Profile statistics read the persisted event and connection
    // records (#188); these tests start with none of either.
    Event.find = async () => [];
    ConnectionRequest.find = async () => [];
  });

  afterEach(function () {
    User.findById = originalFindById;
    User.findOne = originalFindOne;
    User.prototype.save = originalSave;
    Session.findOne = originalFindSession;
    Event.find = originalFindEvent;
    ConnectionRequest.find = originalFindRequest;
  });

  it("returns the public profile shape for a stored user", async function () {
    documents.set("user-alex", makeUser());

    const res = await request(app).get("/api/users/user-alex").set("Cookie", signIn("user-alex"));

    expect(res.status).to.equal(200);
    expect(res.body.id).to.equal("user-alex");
    expect(res.body.username).to.equal("alexmorgan");
    expect(res.body).to.not.have.property("email");
    expect(res.body).to.not.have.property("credentials");
    expect(res.body.stats).to.be.an("object");
    expect(res.body.stats).to.have.all.keys("connections", "hosted", "attended");
  });

  it("returns no statistics while a profile is incomplete", async function () {
    documents.set("user-new", makeUser({ _id: "user-new", username: null, profileComplete: false }));

    const res = await request(app).get("/api/users/user-new").set("Cookie", signIn("user-new"));

    expect(res.status).to.equal(200);
    expect(res.body).to.not.have.property("stats");
  });

  it("returns the shared 404 when the user does not exist", async function () {
    documents.set("user-alex", makeUser());

    const res = await request(app).get("/api/users/user-missing").set("Cookie", signIn("user-alex"));

    expect(res.status).to.equal(404);
    expect(res.body.error.code).to.equal("NOT_FOUND");
  });

  it("updates the profile of the acting user", async function () {
    documents.set("user-alex", makeUser());

    const res = await request(app)
      .patch("/api/users/user-alex")
      .set("Cookie", signIn("user-alex"))
      .send({ bio: "A new bio." });

    expect(res.status).to.equal(200);
    expect(res.body.bio).to.equal("A new bio.");
  });

  it("refuses to update someone else's profile", async function () {
    documents.set("user-alex", makeUser());
    documents.set("user-jordan", makeUser({ _id: "user-jordan", username: "jordanlee" }));

    const res = await request(app)
      .patch("/api/users/user-alex")
      .set("Cookie", signIn("user-jordan"))
      .send({ bio: "A new bio." });

    expect(res.status).to.equal(403);
    expect(res.body.error.code).to.equal("FORBIDDEN");
  });

  it("rejects a username another user already holds", async function () {
    documents.set("user-alex", makeUser());
    usernameHolder = makeUser({ _id: "user-jordan", username: "jordanlee" });

    const res = await request(app)
      .patch("/api/users/user-alex")
      .set("Cookie", signIn("user-alex"))
      .send({ username: "JordanLee" });

    expect(res.status).to.equal(409);
    expect(res.body.error.code).to.equal("DUPLICATE_USERNAME");
  });

  it("leaves email and credentials out of the serialized user", function () {
    const user = makeUser({
      credentials: { salt: "salt-value", hash: "hash-value" },
    });

    const json = user.toJSON();

    expect(json).to.not.have.property("email");
    expect(json).to.not.have.property("credentials");
    expect(json.id).to.equal("user-alex");
  });
});
