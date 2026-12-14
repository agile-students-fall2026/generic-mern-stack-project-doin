import { randomUUID } from "node:crypto";
import { expect } from "chai";
import { app, request } from "./helpers/http.js";
import { mockOnboardingDatabase } from "./helpers/onboardingDb.js";
import ConnectionRequest from "../src/models/ConnectionRequest.js";
import Event from "../src/models/Event.js";
import Session from "../src/models/Session.js";
import User from "../src/models/User.js";
import { SESSION_LIFETIME_SECONDS, signSessionToken } from "../src/shared/jwt.js";

// Tests for the profile and people discovery endpoints from #98,
// #99, and #100, migrated to the MongoDB-backed routes (#175). The
// User model entry points are stubbed with in-memory documents, the
// same pattern the other MongoDB tests use, so the suite needs no
// running database. The discovery stub applies the filter the route
// builds, so search and interest matching are tested for real.
// Profile setup signs in through the real registration route.
// The other sections sign in the way the event route tests do,
// with a session record and a token the real session middleware
// checks before the route runs. Run
// only these tests with npm test -- --grep '\[Alp\]'
describe("[Alp] Profile and People Discovery API", function () {

  const originalFind = User.find;
  const originalFindById = User.findById;
  const originalFindOne = User.findOne;
  const originalSave = User.prototype.save;

  let documents;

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

  // The seed users from the store, held as database documents.
  function seedDocuments() {
    documents = new Map();
    const seeds = [
      makeUser(),
      makeUser({
        _id: "user-jordan",
        name: "Jordan Lee",
        email: "jordan@example.com",
        username: "jordanlee",
        bio: "Always looking for good music and people to watch movies with.",
        imageUrl: "https://picsum.photos/seed/doin-jordan/200/200",
        interests: ["Music", "Movies"],
      }),
      makeUser({
        _id: "user-sam",
        name: "Sam Rivera",
        email: "sam@example.com",
        username: "samrivera",
        bio: "Into sports, museums, and discovering new activities.",
        imageUrl: "https://picsum.photos/seed/doin-sam/200/200",
        interests: ["Sports", "Art"],
      }),
      makeUser({
        _id: "user-taylor",
        name: "Taylor Brooks",
        email: "taylor@example.com",
        username: "taylorbrooks",
        bio: "Weekend explorer who loves trying new activities around the city.",
        imageUrl: "https://picsum.photos/seed/doin-taylor/200/200",
        interests: ["Hiking", "Music", "Games"],
      }),
      makeUser({
        _id: "user-priya",
        name: "Priya Patel",
        email: "priya@example.com",
        username: "priyapatel",
        bio: "Grad student who studies best with company and good food.",
        imageUrl: "https://picsum.photos/seed/doin-priya/200/200",
        interests: ["Study", "Food"],
      }),
      makeUser({
        _id: "user-viewer",
        name: "Val Viewer",
        email: "viewer@example.com",
        username: "valviewer",
        bio: "Here to find people for the other tests.",
        imageUrl: "https://picsum.photos/seed/doin-viewer/200/200",
        interests: ["Coffee"],
        profileComplete: false,
      }),
      makeUser({
        _id: "user-chris",
        name: "Chris Nguyen",
        email: "chris@example.com",
        username: "chrisnguyen",
        bio: "Morning runner looking for training partners and game nights.",
        imageUrl: "https://picsum.photos/seed/doin-chris/200/200",
        interests: ["Running", "Games"],
      }),
    ];
    for (const user of seeds) documents.set(user.id, user);
  }

  // Applies the filter the discovery route builds, the way the
  // database would: complete profiles only, never the signed in
  // user, a name or username pattern match, and every selected
  // interest present.
  function matchesFilter(user, filter) {
    if (filter.profileComplete !== undefined && user.profileComplete !== filter.profileComplete) {
      return false;
    }
    if (filter._id?.$ne !== undefined && user.id === filter._id.$ne) return false;
    if (filter.$or) {
      const matches = filter.$or.some((clause) => {
        const field = clause.name ? "name" : "username";
        const pattern = new RegExp(clause[field].$regex, clause[field].$options);
        return pattern.test(user[field] ?? "");
      });
      if (!matches) return false;
    }
    if (filter.interests?.$all) {
      const hasEvery = filter.interests.$all.every((interest) => user.interests.includes(interest));
      if (!hasEvery) return false;
    }
    return true;
  }

  describe('POST /api/profiles', () => {
    const credentials = { email: 'profile-setup@example.test', password: 'Password1!' }
    let db
    let client
    let user

    async function register(agent, email) {
      const response = await agent.post('/api/auth/register')
        .send({ name: 'New Person', email, password: credentials.password }).expect(201)
      return response.body
    }

    beforeEach(async () => {
      db = mockOnboardingDatabase()
      client = request(app)
      user = await register(client, credentials.email)
    })

    afterEach(() => db.restore())

    it('sets up the profile of the signed in user', async () => {
      const response = await client.post('/api/profiles')
        .send({ username: 'newperson', bio: 'Hello there', location: 'New York, NY', interests: ['Coffee', 'Study'] })
        .expect(200)

      expect(response.body).to.deep.equal({
        ...user,
        username: 'newperson',
        bio: 'Hello there',
        location: 'New York, NY',
        interests: ['Coffee', 'Study'],
        profileComplete: true,
      })
      expect(db.users.get(user.id).profileComplete).to.equal(true)
    })

    it('preserves selected interests through registration, setup, and session restoration', async () => {
      await client.post(`/api/users/${user.id}/interests`).send({ interests: [' Art ', 'Gaming', 'Art'] }).expect(200)

      const setup = await client.post('/api/profiles')
        .send({ username: ' newperson ', bio: ' Hello there ' }).expect(200)
      const me = await client.get('/api/users/me').expect(200)
      const login = await request(app).post('/api/auth/login').send(credentials).expect(200)

      expect(login.body).to.deep.equal(me.body)
      expect(me.body).to.deep.equal(setup.body).and.deep.equal({
        ...user,
        username: 'newperson',
        bio: 'Hello there',
        interests: ['Art', 'Games'],
        profileComplete: true,
      })
    })

    it('omits interests from the setup write when the stored record has no interests field', async () => {
      delete db.users.get(user.id).interests

      await client.post('/api/profiles').send({ username: 'newperson' }).expect(200)

      const [, update] = db.updateUser.mock.calls[0].arguments
      expect(update.$set).not.to.have.property('interests')
    })

    it('uses the verified account and ignores fields outside the profile allowlist', async () => {
      const other = await register(request(app), 'other-profile-setup@example.test')
      const otherBefore = structuredClone(db.users.get(other.id))
      const ownBefore = structuredClone(db.users.get(user.id))

      const response = await client.post('/api/profiles').set('Mock-User-Id', other.id).send({
        username: 'newperson',
        id: other.id,
        userId: other.id,
        email: 'unrelated@example.test',
        credentials: { salt: 'spoofed', hash: 'spoofed' },
        profileComplete: false,
      }).expect(200)

      expect(response.body).to.deep.equal({ ...user, username: 'newperson', profileComplete: true })
      expect(db.users.get(other.id)).to.deep.equal(otherBefore)
      expect(db.users.get(user.id)).to.include({ email: ownBefore.email })
      expect(db.users.get(user.id).credentials).to.deep.equal(ownBefore.credentials)
    })

    it('returns 401 without a session even with a valid legacy mock identity', async () => {
      const response = await request(app).post('/api/profiles')
        .set('Mock-User-Id', 'user-alex').send({ username: 'newperson' }).expect(401)

      expect(response.body.error.code).to.equal('AUTH_REQUIRED')
      expect(db.updateUser.mock.callCount()).to.equal(0)
    })

    it('returns 400 when the username is missing', async () => {
      const response = await client.post('/api/profiles').send({ bio: 'Hello there' }).expect(400)

      expect(response.body.error.code).to.equal('VALIDATION_ERROR')
      expect(db.updateUser.mock.callCount()).to.equal(0)
      expect(db.users.get(user.id).profileComplete).to.equal(false)
    })

    it('returns 400 for an interest that is not on the shared list', async () => {
      const response = await client.post('/api/profiles')
        .send({ username: 'newperson', interests: ['Skydiving'] }).expect(400)

      expect(response.body.error.code).to.equal('VALIDATION_ERROR')
      expect(db.updateUser.mock.callCount()).to.equal(0)
      expect(db.users.get(user.id).profileComplete).to.equal(false)
    })

    it('returns 409 when the username is already taken with different letter case', async () => {
      db.users.set('user-alex', { _id: 'user-alex', username: 'alexmorgan' })
      const response = await client.post('/api/profiles').send({ username: 'AlexMorgan' }).expect(409)

      expect(response.body.error.code).to.equal('DUPLICATE_USERNAME')
      expect(db.updateUser.mock.callCount()).to.equal(0)
      expect(db.users.get(user.id).profileComplete).to.equal(false)
    })

    it('returns the username conflict response when the database rejects the write after the lookup', async () => {
      const before = structuredClone(db.users.get(user.id))
      db.updateUser.mock.mockImplementationOnce(async () => {
        throw Object.assign(new Error('duplicate username'), { code: 11000, keyPattern: { username: 1 } })
      })

      const response = await client.post('/api/profiles')
        .send({ username: 'newperson', bio: 'Please save' }).expect(409)

      expect(response.body).to.deep.equal({
        error: { code: 'DUPLICATE_USERNAME', message: 'That username is already taken.' },
      })
      expect(db.users.get(user.id)).to.deep.equal(before)
    })

    it('returns a sanitized server error for a duplicate-key error unrelated to usernames', async () => {
      const before = structuredClone(db.users.get(user.id))
      db.updateUser.mock.mockImplementationOnce(async () => {
        throw Object.assign(new Error('private database diagnostic'), { code: 11000, keyPattern: { email: 1 } })
      })

      const response = await client.post('/api/profiles').send({ username: 'newperson' }).expect(500)

      expect(response.body).to.deep.equal({
        error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected server error occurred.' },
      })
      expect(db.users.get(user.id)).to.deep.equal(before)
    })
  })

  describe('PATCH /api/users/:userId database conflicts', () => {
    let db
    let client
    let user

    beforeEach(async () => {
      db = mockOnboardingDatabase()
      client = request(app)
      const response = await client.post('/api/auth/register')
        .send({ name: 'Profile Editor', email: 'profile-edit@example.test', password: 'Password1!' })
        .expect(201)
      user = response.body
      await client.post('/api/profiles').send({ username: 'existingname', bio: 'Saved bio' }).expect(200)
    })

    afterEach(() => db.restore())

    it('returns 409 when another user claims the username during the edit', async () => {
      const before = structuredClone(db.users.get(user.id))
      db.updateUser.mock.mockImplementationOnce(async () => {
        db.users.set('user-winner', { _id: 'user-winner', username: 'ClaimedName' })
        throw Object.assign(new Error('duplicate username'), { code: 11000, keyPattern: { username: 1 } })
      })

      const response = await client.patch(`/api/users/${user.id}`)
        .send({ username: 'claimedname', bio: 'Should not save' }).expect(409)

      expect(response.body).to.deep.equal({
        error: { code: 'DUPLICATE_USERNAME', message: 'That username is already taken.' },
      })
      expect(db.users.get(user.id)).to.deep.equal(before)
    })

    it('keeps unrelated duplicate-key errors as sanitized server errors', async () => {
      const before = structuredClone(db.users.get(user.id))
      db.updateUser.mock.mockImplementationOnce(async () => {
        throw Object.assign(new Error('private database diagnostic'), { code: 11000, keyPattern: { email: 1 } })
      })

      const response = await client.patch(`/api/users/${user.id}`)
        .send({ username: 'newname', bio: 'Should not save' }).expect(500)

      expect(response.body).to.deep.equal({
        error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected server error occurred.' },
      })
      expect(db.users.get(user.id)).to.deep.equal(before)
    })
  })

  describe("the routes backed by the User model", function () {
    const originalFindSession = Session.findOne;
    const originalFindEvent = Event.find;
    const originalFindRequest = ConnectionRequest.find;

    let sessions;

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

    beforeEach(function () {
      seedDocuments();
      sessions = new Map();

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
      User.findOne = (query) => ({
        collation: () =>
          Promise.resolve(
            [...documents.values()].find(
              (user) => user.username && user.username.toLowerCase() === query.username.toLowerCase(),
            ) ?? null,
          ),
      });
      User.find = async (filter) =>
        [...documents.values()].filter((user) => matchesFilter(user, filter));
      User.prototype.save = async function () {
        return this;
      };
      // Profile statistics read the persisted event and
      // connection records (#188); these tests use none.
      Event.find = async () => [];
      ConnectionRequest.find = async () => [];
    });

    afterEach(function () {
      User.find = originalFind;
      User.findById = originalFindById;
      User.findOne = originalFindOne;
      User.prototype.save = originalSave;
      Session.findOne = originalFindSession;
      Event.find = originalFindEvent;
      ConnectionRequest.find = originalFindRequest;
    });

    describe("GET /api/users/:userId", function () {
      it("returns an existing profile", async function () {
        const response = await request(app).get("/api/users/user-alex").set("Cookie", signIn("user-alex"));

        expect(response.status).to.equal(200);
        expect(response.body.id).to.equal("user-alex");
        expect(response.body.name).to.equal("Alex Morgan");
        expect(response.body.username).to.equal("alexmorgan");
        expect(response.body.interests).to.deep.equal(["Coffee", "Hiking"]);
      });

      it("returns 404 for a user that does not exist", async function () {
        const response = await request(app).get("/api/users/user-nobody").set("Cookie", signIn("user-alex"));

        expect(response.status).to.equal(404);
        expect(response.body.error.code).to.equal("NOT_FOUND");
      });

      it("does not send private information", async function () {
        const response = await request(app).get("/api/users/user-alex").set("Cookie", signIn("user-alex"));

        expect(response.body).to.not.have.property("email");
        expect(response.body).to.not.have.property("credentials");
        expect(response.body).to.not.have.property("password");
      });
    });


    describe("PATCH /api/users/:userId", function () {
      it("updates the profile of the signed in user", async function () {
        const response = await request(app)
          .patch("/api/users/user-alex")
          .set("Cookie", signIn("user-alex"))
          .send({ bio: "Updated bio", interests: ["Coffee", "Running"] });

        expect(response.status).to.equal(200);
        expect(response.body.bio).to.equal("Updated bio");
        expect(response.body.interests).to.deep.equal(["Coffee", "Running"]);
      });

      it("returns 403 when updating another user", async function () {
        const response = await request(app)
          .patch("/api/users/user-jordan")
          .set("Cookie", signIn("user-alex"))
          .send({ bio: "Updated bio" });

        expect(response.status).to.equal(403);
        expect(response.body.error.code).to.equal("FORBIDDEN");
      });

      it("returns 404 for a user that does not exist", async function () {
        const response = await request(app)
          .patch("/api/users/user-nobody")
          .set("Cookie", signIn("user-alex"))
          .send({ bio: "Updated bio" });

        expect(response.status).to.equal(404);
        expect(response.body.error.code).to.equal("NOT_FOUND");
      });

      it("returns 400 for an interest that is not on the shared list", async function () {
        const response = await request(app)
          .patch("/api/users/user-alex")
          .set("Cookie", signIn("user-alex"))
          .send({ interests: ["Skydiving"] });

        expect(response.status).to.equal(400);
        expect(response.body.error.code).to.equal("VALIDATION_ERROR");
      });

      it("returns 409 when the username is already taken", async function () {
        const response = await request(app)
          .patch("/api/users/user-alex")
          .set("Cookie", signIn("user-alex"))
          .send({ username: "jordanlee" });

        expect(response.status).to.equal(409);
        expect(response.body.error.code).to.equal("DUPLICATE_USERNAME");
      });
    });

    describe("GET /api/users", function () {
      it("returns the discoverable users", async function () {
        const response = await request(app).get("/api/users").set("Cookie", signIn("user-viewer"));

        expect(response.status).to.equal(200);
        expect(response.body).to.have.lengthOf(6);
      });

      it("leaves out the signed in user", async function () {
        const response = await request(app)
          .get("/api/users")
          .set("Cookie", signIn("user-alex"));

        expect(response.status).to.equal(200);
        expect(response.body).to.have.lengthOf(5);
        const ids = response.body.map((person) => person.id);
        expect(ids).to.not.include("user-alex");
      });

      it("does not send private information", async function () {
        const response = await request(app).get("/api/users").set("Cookie", signIn("user-viewer"));

        for (const person of response.body) {
          expect(person).to.not.have.property("email");
          expect(person).to.not.have.property("credentials");
          expect(person).to.not.have.property("password");
        }
      });

      it("finds users by part of their name", async function () {
        const response = await request(app).get("/api/users").set("Cookie", signIn("user-viewer")).query({ search: "alex" });

        expect(response.status).to.equal(200);
        expect(response.body).to.have.lengthOf(1);
        expect(response.body[0].id).to.equal("user-alex");
      });

      it("finds users by username in any capital letters", async function () {
        const response = await request(app).get("/api/users").set("Cookie", signIn("user-viewer")).query({ search: "PriyaPatel" });

        expect(response.status).to.equal(200);
        expect(response.body).to.have.lengthOf(1);
        expect(response.body[0].id).to.equal("user-priya");
      });

      it("filters users by one interest", async function () {
        const response = await request(app).get("/api/users").set("Cookie", signIn("user-viewer")).query({ interest: "Coffee" });

        expect(response.status).to.equal(200);
        expect(response.body).to.have.lengthOf(1);
        expect(response.body[0].id).to.equal("user-alex");
      });

      it("filters users by interest in any capital letters", async function () {
        const response = await request(app).get("/api/users").set("Cookie", signIn("user-viewer")).query({ interest: "hiking" });

        expect(response.status).to.equal(200);
        expect(response.body).to.have.lengthOf(2);
      });

      it("needs every selected interest to match", async function () {
        const response = await request(app)
          .get("/api/users")
          .set("Cookie", signIn("user-viewer"))
          .query({ interest: ["Hiking", "Music"] });

        expect(response.status).to.equal(200);
        expect(response.body).to.have.lengthOf(1);
        expect(response.body[0].id).to.equal("user-taylor");
      });

      it("combines search and interest filtering", async function () {
        const response = await request(app)
          .get("/api/users")
          .set("Cookie", signIn("user-viewer"))
          .query({ search: "taylor", interest: "Games" });

        expect(response.status).to.equal(200);
        expect(response.body).to.have.lengthOf(1);
        expect(response.body[0].id).to.equal("user-taylor");
      });

      it("returns an empty list when search and interest do not match together", async function () {
        const response = await request(app)
          .get("/api/users")
          .set("Cookie", signIn("user-viewer"))
          .query({ search: "alex", interest: "Games" });

        expect(response.status).to.equal(200);
        expect(response.body).to.deep.equal([]);
      });

      it("returns an empty list when nothing matches", async function () {
        const response = await request(app).get("/api/users").set("Cookie", signIn("user-viewer")).query({ search: "zzzzz" });

        expect(response.status).to.equal(200);
        expect(response.body).to.deep.equal([]);
      });

      it("returns 400 for an interest that is not on the shared list", async function () {
        const response = await request(app).get("/api/users").set("Cookie", signIn("user-viewer")).query({ interest: "Skydiving" });

        expect(response.status).to.equal(400);
        expect(response.body.error.code).to.equal("VALIDATION_ERROR");
      });

describe("[Maurice] Shared-interest discovery relevance", function () {
  it("ranks people by shared-interest count", async function () {
    documents.get("user-viewer").interests = [
      "Music", "Games", "Hiking"
    ];

    const response = await request(app)
      .get("/api/users")
      .set("Cookie", signIn("user-viewer"));

    expect(response.status).to.equal(200);

    expect(response.body.map((person) => person.id))
      .to.deep.equal([
        "user-taylor",
        "user-alex",
        "user-chris",
        "user-jordan",
        "user-priya",
        "user-sam"
      ]);
  });

  it("breaks ties deterministically when the viewer has no interests", async function () {
    documents.get("user-viewer").interests = [];

    const response = await request(app)
      .get("/api/users")
      .set("Cookie", signIn("user-viewer"));

    expect(response.status).to.equal(200);

    expect(response.body.map((person) => person.id))
      .to.deep.equal([
        "user-alex",
        "user-chris",
        "user-jordan",
        "user-priya",
        "user-sam",
        "user-taylor"
      ]);
  });

  it("keeps people with no shared interests in the results", async function () {
    documents.get("user-viewer").interests = ["Coffee"];
    documents.get("user-sam").interests = [];

    const response = await request(app)
      .get("/api/users")
      .set("Cookie", signIn("user-viewer"));

    expect(response.status).to.equal(200);
    expect(response.body).to.have.lengthOf(6);
    expect(response.body[0].id).to.equal("user-alex");

    expect(response.body.map((person) => person.id))
      .to.include("user-sam");
  });

  it("preserves combined search and interest filters while ranking", async function () {
    documents.get("user-viewer").interests = [
      "Music", "Hiking", "Games"
    ];

    documents.get("user-taylor").name = "Taylor Lee";
    documents.get("user-jordan").interests = [
      "Music", "Hiking"
    ];

    documents.get("user-sam").name = "Sam Lee";
    documents.get("user-sam").interests = ["Music"];

    documents.get("user-alex").interests = [
      "Music", "Hiking", "Games"
    ];

    const response = await request(app)
      .get("/api/users")
      .set("Cookie", signIn("user-viewer"))
      .query({
        search: "lee",
        interest: ["Music", "Hiking"]
      });

    expect(response.status).to.equal(200);

    expect(response.body.map((person) => person.id))
      .to.deep.equal([
        "user-taylor",
        "user-jordan"
      ]);
  });
});

    });
  });
});
