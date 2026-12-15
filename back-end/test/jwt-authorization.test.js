import { randomBytes, randomUUID } from "node:crypto";
import { expect } from "chai";
import { app, request } from "./helpers/http.js";
import { mockEventDatabase } from "./helpers/eventDb.js";
import { getFutureEventFixtures } from "./helpers/fixtures.js";
import ConnectionRequest from "../src/models/ConnectionRequest.js";
import Session from "../src/models/Session.js";
import User from "../src/models/User.js";
import { SESSION_LIFETIME_SECONDS, signSessionToken } from "../src/shared/jwt.js";

// JWT authorization audit (#190). Every protected route is
// checked against the rules from #161: a request needs a valid,
// unexpired session token for the account it acts for, the
// legacy Mock-User-Id header signs nobody in, and one user
// cannot read or change another user's private resources. The
// model entry points are stubbed with in-memory documents, the
// same pattern the other MongoDB tests use, and sign-in goes
// through the real session middleware.
describe("[Alp] JWT authorization across protected routes", function () {
  const originalFindById = User.findById;
  const originalFind = User.find;
  const originalExists = User.exists;
  const originalFindByIdAndUpdate = User.findByIdAndUpdate;
  const originalFindSession = Session.findOne;
  const originalFindRequests = ConnectionRequest.find;
  const originalFindRequestById = ConnectionRequest.findById;
  const events = getFutureEventFixtures();

  let db;
  let documents;
  let sessions;
  let pendingRequest;

  function makeUser(overrides = {}) {
    return new User({
      _id: "user-alex",
      name: "Alex Morgan",
      email: "alex@example.com",
      username: "alexmorgan",
      bio: "",
      location: "",
      imageUrl: "",
      interests: [],
      profileComplete: true,
      credentials: { salt: "a".repeat(32), hash: "b".repeat(128) },
      ...overrides,
    });
  }

  // Signs a user in with a session record and a signed token,
  // the way the profile MongoDB tests do.
  function signIn(userId, issuedAt = Math.floor(Date.now() / 1000)) {
    const sessionId = randomUUID();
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

  function expiredCookie(userId) {
    const issuedAt = Math.floor(Date.now() / 1000) - SESSION_LIFETIME_SECONDS - 60;
    return signIn(userId, issuedAt);
  }

  function wrongSecretCookie(userId) {
    const token = signSessionToken(
      { userId, sessionId: randomUUID(), issuedAt: Math.floor(Date.now() / 1000) },
      randomBytes(32),
    );
    return `doin_session=${token}`;
  }

  // Creates the session record first, then signs its token
  // with the wrong secret. The record exists and matches the
  // token, so a rejection can only come from the signature
  // check, never from a missing session record.
  function wrongSignatureCookie(userId) {
    const sessionId = randomUUID();
    const issuedAt = Math.floor(Date.now() / 1000);
    sessions.set(sessionId, {
      _id: sessionId,
      userId,
      createdAt: new Date(issuedAt * 1000),
      expiresAt: new Date((issuedAt + SESSION_LIFETIME_SECONDS) * 1000),
      revokedAt: null,
    });
    const token = signSessionToken({ userId, sessionId, issuedAt }, randomBytes(32));
    return `doin_session=${token}`;
  }

  // Creates a session record that is already revoked, the
  // state signing out leaves behind, with a correctly signed
  // token for it.
  function revokedCookie(userId) {
    const sessionId = randomUUID();
    const issuedAt = Math.floor(Date.now() / 1000);
    sessions.set(sessionId, {
      _id: sessionId,
      userId,
      createdAt: new Date(issuedAt * 1000),
      expiresAt: new Date((issuedAt + SESSION_LIFETIME_SECONDS) * 1000),
      revokedAt: new Date(),
    });
    const token = signSessionToken(
      { userId, sessionId, issuedAt },
      app.locals.authConfig.jwtSecret,
    );
    return `doin_session=${token}`;
  }

  beforeEach(function () {
    documents = new Map();
    sessions = new Map();
    for (const user of [
      makeUser(),
      makeUser({ _id: "user-jordan", name: "Jordan Lee", email: "jordan@example.com", username: "jordanlee" }),
      makeUser({ _id: "user-sam", name: "Sam Rivera", email: "sam@example.com", username: "samrivera" }),
    ]) {
      documents.set(user.id, user);
    }

    Session.findOne = async (filter) => {
      const record = sessions.get(filter._id);
      return record?.userId === filter.userId ? record : null;
    };
    // The session middleware reads the user through a select
    // query while the routes read the document itself, so the
    // stub answers both shapes.
    User.findById = (id) => {
      const user = documents.get(id) ?? null;
      const result = Promise.resolve(user);
      result.select = async () => user;
      return result;
    };
    User.find = async () => [];
    User.exists = async ({ _id }) => (documents.has(_id) ? { _id } : null);
    User.findByIdAndUpdate = async (id, update) => {
      const user = documents.get(id) ?? null;
      if (user && update.$set) Object.assign(user, update.$set);
      return user;
    };

    pendingRequest = new ConnectionRequest({
      senderId: "user-alex",
      recipientId: "user-jordan",
      status: "pending",
    });
    ConnectionRequest.find = async () => [];
    ConnectionRequest.findById = async (id) =>
      id === pendingRequest.id ? pendingRequest : null;

    db = mockEventDatabase();
    db.setEvents(events);
  });

  afterEach(function () {
    User.findById = originalFindById;
    User.find = originalFind;
    User.exists = originalExists;
    User.findByIdAndUpdate = originalFindByIdAndUpdate;
    Session.findOne = originalFindSession;
    ConnectionRequest.find = originalFindRequests;
    ConnectionRequest.findById = originalFindRequestById;
    db.restore();
  });

  // Every route that requires sign in, with a small valid body
  // where the route expects one. Registration and login are
  // public by design. Event discovery and event details require
  // sign in on the current routes, and the event categories,
  // the interest catalog, and the health check are public reads.
  const protectedRoutes = [
    ["get", "/api/users/me"],
    ["get", "/api/users"],
    ["get", "/api/users/user-alex"],
    ["patch", "/api/users/user-alex", { bio: "A new bio." }],
    ["post", "/api/profiles", { username: "alexmorgan", name: "Alex Morgan" }],
    ["post", "/api/users/user-alex/interests", { interests: ["Coffee"] }],
    ["get", "/api/events"],
    ["get", "/api/events/event-1"],
    ["post", "/api/events", {}],
    ["patch", "/api/events/event-1", { title: "A new title" }],
    ["delete", "/api/events/event-1"],
    ["post", "/api/events/event-1/rsvp"],
    ["delete", "/api/events/event-1/rsvp"],
    ["get", "/api/users/user-alex/events"],
    ["post", "/api/connections/requests", { recipientId: "user-jordan" }],
    ["get", "/api/users/user-alex/connection-requests"],
    ["patch", "/api/connections/requests/00000000-0000-4000-8000-000000000000", { status: "accepted" }],
    ["get", "/api/users/user-alex/connections"],
    ["delete", "/api/users/user-alex/connections/user-jordan"],
  ];

  function call([method, path, body]) {
    const req = request(app)[method](path);
    return body === undefined ? req : req.send(body);
  }

  it("rejects every protected route without sign in", async function () {
    for (const route of protectedRoutes) {
      const res = await call(route);
      expect(res.status, route[1]).to.equal(401);
      expect(res.body.error.code, route[1]).to.equal("AUTH_REQUIRED");
    }
  });

  it("rejects every protected route with a malformed token", async function () {
    for (const route of protectedRoutes) {
      const res = await call(route).set("Cookie", "doin_session=not-a-token");
      expect(res.status, route[1]).to.equal(401);
      expect(res.body.error.code, route[1]).to.equal("INVALID_TOKEN");
    }
  });

  it("rejects every protected route with an expired token", async function () {
    for (const route of protectedRoutes) {
      const res = await call(route).set("Cookie", expiredCookie("user-alex"));
      expect(res.status, route[1]).to.equal(401);
      expect(res.body.error.code, route[1]).to.equal("TOKEN_EXPIRED");
    }
  });

  it("rejects every protected route with a token signed by another secret", async function () {
    for (const route of protectedRoutes) {
      const res = await call(route).set("Cookie", wrongSecretCookie("user-alex"));
      expect(res.status, route[1]).to.equal(401);
      expect(res.body.error.code, route[1]).to.equal("INVALID_TOKEN");
    }
  });

  it("rejects a wrong signature even when the session record exists", async function () {
    for (const route of protectedRoutes) {
      const res = await call(route).set("Cookie", wrongSignatureCookie("user-alex"));
      expect(res.status, route[1]).to.equal(401);
      expect(res.body.error.code, route[1]).to.equal("INVALID_TOKEN");
    }
  });

  it("rejects every protected route with a revoked session", async function () {
    for (const route of protectedRoutes) {
      const res = await call(route).set("Cookie", revokedCookie("user-alex"));
      expect(res.status, route[1]).to.equal(401);
      expect(res.body.error.code, route[1]).to.equal("SESSION_REVOKED");
    }
  });

  it("the Mock-User-Id header cannot sign anybody in", async function () {
    for (const route of protectedRoutes) {
      const res = await call(route).set("Mock-User-Id", "user-alex");
      expect(res.status, route[1]).to.equal(401);
    }
  });

  it("accepts a valid session on the protected routes", async function () {
    const cookie = signIn("user-alex");

    const me = await request(app).get("/api/users/me").set("Cookie", cookie);
    expect(me.status).to.equal(200);
    expect(me.body.id).to.equal("user-alex");

    const profile = await request(app).get("/api/users/user-alex").set("Cookie", cookie);
    expect(profile.status).to.equal(200);

    const discovery = await request(app).get("/api/users").set("Cookie", cookie);
    expect(discovery.status).to.equal(200);

    const interests = await request(app)
      .post("/api/users/user-alex/interests")
      .set("Cookie", cookie)
      .send({ interests: ["Coffee"] });
    expect(interests.status).to.equal(200);
    expect(interests.body.interests).to.deep.equal(["Coffee"]);

    const myEvents = await request(app).get("/api/users/user-alex/events").set("Cookie", cookie);
    expect(myEvents.status).to.equal(200);

    const requests = await request(app).get("/api/users/user-alex/connection-requests").set("Cookie", cookie);
    expect(requests.status).to.equal(200);

    const connections = await request(app).get("/api/users/user-alex/connections").set("Cookie", cookie);
    expect(connections.status).to.equal(200);
  });

  it("keeps the public routes public", async function () {
    const health = await request(app).get("/api/health");
    expect(health.status).to.equal(200);

    const categories = await request(app).get("/api/events/categories");
    expect(categories.status).to.equal(200);

    const catalog = await request(app).get("/api/interests");
    expect(catalog.status).to.equal(200);
  });

  it("stops one user from changing another user's profile and interests", async function () {
    const cookie = signIn("user-jordan");

    const profile = await request(app)
      .patch("/api/users/user-alex")
      .set("Cookie", cookie)
      .send({ bio: "Changed by someone else." });
    expect(profile.status).to.equal(403);

    const interests = await request(app)
      .post("/api/users/user-alex/interests")
      .set("Cookie", cookie)
      .send({ interests: ["Music"] });
    expect(interests.status).to.equal(403);
  });

  it("stops a non organizer from editing or cancelling an event", async function () {
    const cookie = signIn("user-jordan");

    const edited = await request(app)
      .patch("/api/events/event-1")
      .set("Cookie", cookie)
      .send({ title: "Changed by someone else" });
    expect(edited.status).to.equal(403);

    const cancelled = await request(app)
      .delete("/api/events/event-1")
      .set("Cookie", cookie);
    expect(cancelled.status).to.equal(403);
  });

  it("stops one user from reading another user's private lists", async function () {
    const cookie = signIn("user-jordan");

    const myEvents = await request(app).get("/api/users/user-alex/events").set("Cookie", cookie);
    expect(myEvents.status).to.equal(403);

    const requests = await request(app).get("/api/users/user-alex/connection-requests").set("Cookie", cookie);
    expect(requests.status).to.equal(403);

    const connections = await request(app).get("/api/users/user-alex/connections").set("Cookie", cookie);
    expect(connections.status).to.equal(403);

    const disconnect = await request(app)
      .delete("/api/users/user-alex/connections/user-jordan")
      .set("Cookie", cookie);
    expect(disconnect.status).to.equal(403);
  });

  it("only the recipient can accept a connection request", async function () {
    const path = `/api/connections/requests/${pendingRequest.id}`;

    const outsider = await request(app)
      .patch(path)
      .set("Cookie", signIn("user-sam"))
      .send({ status: "accepted" });
    expect(outsider.status).to.equal(403);

    const sender = await request(app)
      .patch(path)
      .set("Cookie", signIn("user-alex"))
      .send({ status: "accepted" });
    expect(sender.status).to.equal(403);
  });

  it("an RSVP always acts for the signed in user, never a supplied one", async function () {
    const res = await request(app)
      .post("/api/events/event-1/rsvp")
      .set("Cookie", signIn("user-jordan"))
      .send({ userId: "user-alex" });

    expect(res.status).to.equal(200);
    expect(res.body.attendeeIds).to.deep.equal(["user-jordan"]);
    expect(db.events[0].attendeeIds).to.include("user-jordan");
    expect(db.events[0].attendeeIds).to.not.include("user-alex");
  });

  it("profile responses never expose email or credentials", async function () {
    const res = await request(app)
      .get("/api/users/user-alex")
      .set("Cookie", signIn("user-alex"));

    expect(res.status).to.equal(200);
    expect(res.body).to.not.have.property("email");
    expect(res.body).to.not.have.property("credentials");
    expect(res.body).to.not.have.property("password");
  });

  it("rejected mutations leave the records unchanged", async function () {
    const noSignIn = await request(app)
      .patch("/api/events/event-1")
      .send({ title: "Changed without sign in" });
    expect(noSignIn.status).to.equal(401);
    expect(db.events[0].title).to.equal("Tennis Meetup");
    expect(db.writeCalls).to.equal(0);

    const cookie = signIn("user-jordan");

    const edited = await request(app)
      .patch("/api/events/event-1")
      .set("Cookie", cookie)
      .send({ title: "Changed by someone else" });
    expect(edited.status).to.equal(403);
    expect(db.events[0].title).to.equal("Tennis Meetup");

    const cancelled = await request(app)
      .delete("/api/events/event-1")
      .set("Cookie", cookie);
    expect(cancelled.status).to.equal(403);
    expect(db.events[0].status).to.equal("active");
    expect(db.writeCalls).to.equal(0);

    const rsvp = await request(app).post("/api/events/event-1/rsvp");
    expect(rsvp.status).to.equal(401);
    expect(db.events[0].attendeeIds).to.deep.equal([]);
    expect(db.writeCalls).to.equal(0);

    const bio = await request(app)
      .patch("/api/users/user-alex")
      .set("Cookie", cookie)
      .send({ bio: "Changed by someone else." });
    expect(bio.status).to.equal(403);
    expect(documents.get("user-alex").bio).to.equal("");
  });

  it("leaving an event only removes the signed in user", async function () {
    const event = {
      ...events[0],
      organizerId: "user-sam",
      attendeeIds: ["user-alex", "user-jordan"],
    };
    db.setEvents([event, ...events.slice(1)]);

    const res = await request(app)
      .delete("/api/events/event-1/rsvp")
      .set("Cookie", signIn("user-jordan"))
      .send({ userId: "user-alex" });

    expect(res.status).to.equal(200);
    expect(res.body.attendeeIds).to.deep.equal(["user-alex"]);
    expect(db.events[0].attendeeIds).to.deep.equal(["user-alex"]);
  });

  it("another user sees only the public profile, with events, attendance, and connections present", async function () {
    ConnectionRequest.find = async () => [
      new ConnectionRequest({
        senderId: "user-alex",
        recipientId: "user-jordan",
        status: "accepted",
      }),
    ];
    const attendedEvent = { ...events[1], attendeeIds: ["user-alex"] };
    db.setEvents([events[0], attendedEvent]);

    const res = await request(app)
      .get("/api/users/user-alex")
      .set("Cookie", signIn("user-jordan"));

    expect(res.status).to.equal(200);
    expect(Object.keys(res.body).sort()).to.deep.equal([
      "bio",
      "id",
      "imageUrl",
      "interests",
      "location",
      "name",
      "profileComplete",
      "stats",
      "username",
    ]);
    expect(res.body.name).to.equal("Alex Morgan");
    expect(res.body.username).to.equal("alexmorgan");
    expect(res.body.stats).to.deep.equal({
      connections: 1,
      hosted: 1,
      attended: 1,
    });
    expect(res.body).to.not.have.property("email");
    expect(res.body).to.not.have.property("credentials");
    expect(res.body).to.not.have.property("password");
  });
});
