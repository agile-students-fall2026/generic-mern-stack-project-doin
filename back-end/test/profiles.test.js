import { expect } from "chai";
import request from "supertest";
import { createApp } from "../src/app.js";
import { resetStore } from "../src/data/store.js";
import User from "../src/models/User.js";

// Tests for the profile and people discovery endpoints from #98,
// #99, and #100, migrated to the MongoDB-backed routes (#175). The
// User model entry points are stubbed with in-memory documents, the
// same pattern the other MongoDB tests use, so the suite needs no
// running database. The discovery stub applies the filter the route
// builds, so search and interest matching are tested for real.
// Identity still resolves through the mock identity middleware and
// the seeded store, exactly as it does for the running server. Run
// only these tests with npm test -- --grep '\[Alp\]'
describe("[Alp] Profile and People Discovery API", function () {
  const app = createApp();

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

  beforeEach(function () {
    resetStore();
    seedDocuments();

    User.findById = async (id) => documents.get(id) ?? null;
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
  });

  afterEach(function () {
    User.find = originalFind;
    User.findById = originalFindById;
    User.findOne = originalFindOne;
    User.prototype.save = originalSave;
  });

  // Registers a new user through the auth endpoint from #93 and adds
  // the database record registration creates. Returns the public
  // record. New users start with no profile set up.
  async function registerUser() {
    const response = await request(app)
      .post("/api/auth/register")
      .send({ name: "New Person", email: "new@example.com", password: "Passw0rd!" });
    const user = new User({
      _id: response.body.id,
      name: "New Person",
      email: "new@example.com",
      username: null,
      profileComplete: false,
    });
    documents.set(user.id, user);
    return response.body;
  }

  describe("GET /api/users/:userId", function () {
    it("returns an existing profile", async function () {
      const response = await request(app).get("/api/users/user-alex");

      expect(response.status).to.equal(200);
      expect(response.body.id).to.equal("user-alex");
      expect(response.body.name).to.equal("Alex Morgan");
      expect(response.body.username).to.equal("alexmorgan");
      expect(response.body.interests).to.deep.equal(["Coffee", "Hiking"]);
    });

    it("returns 404 for a user that does not exist", async function () {
      const response = await request(app).get("/api/users/user-nobody");

      expect(response.status).to.equal(404);
      expect(response.body.error.code).to.equal("NOT_FOUND");
    });

    it("does not send private information", async function () {
      const response = await request(app).get("/api/users/user-alex");

      expect(response.body).to.not.have.property("email");
      expect(response.body).to.not.have.property("credentials");
      expect(response.body).to.not.have.property("password");
    });
  });

  describe("POST /api/profiles", function () {
    it("sets up the profile of the signed in user", async function () {
      const user = await registerUser();

      const response = await request(app)
        .post("/api/profiles")
        .set("Mock-User-Id", user.id)
        .send({
          username: "newperson",
          bio: "Hello there",
          location: "New York, NY",
          interests: ["Coffee", "Study"],
        });

      expect(response.status).to.equal(200);
      expect(response.body.username).to.equal("newperson");
      expect(response.body.bio).to.equal("Hello there");
      expect(response.body.interests).to.deep.equal(["Coffee", "Study"]);
      expect(response.body.profileComplete).to.equal(true);
    });

    it("returns 401 when no user is signed in", async function () {
      const response = await request(app)
        .post("/api/profiles")
        .send({ username: "newperson" });

      expect(response.status).to.equal(401);
      expect(response.body.error.code).to.equal("INVALID_MOCK_IDENTITY");
    });

    it("returns 400 when the username is missing", async function () {
      const user = await registerUser();

      const response = await request(app)
        .post("/api/profiles")
        .set("Mock-User-Id", user.id)
        .send({ bio: "Hello there" });

      expect(response.status).to.equal(400);
      expect(response.body.error.code).to.equal("VALIDATION_ERROR");
    });

    it("returns 400 for an interest that is not on the shared list", async function () {
      const user = await registerUser();

      const response = await request(app)
        .post("/api/profiles")
        .set("Mock-User-Id", user.id)
        .send({ username: "newperson", interests: ["Skydiving"] });

      expect(response.status).to.equal(400);
      expect(response.body.error.code).to.equal("VALIDATION_ERROR");
    });

    it("returns 409 when the username is already taken", async function () {
      const user = await registerUser();

      const response = await request(app)
        .post("/api/profiles")
        .set("Mock-User-Id", user.id)
        .send({ username: "alexmorgan" });

      expect(response.status).to.equal(409);
      expect(response.body.error.code).to.equal("DUPLICATE_USERNAME");
    });
  });

  describe("PATCH /api/users/:userId", function () {
    it("updates the profile of the signed in user", async function () {
      const response = await request(app)
        .patch("/api/users/user-alex")
        .set("Mock-User-Id", "user-alex")
        .send({ bio: "Updated bio", interests: ["Coffee", "Running"] });

      expect(response.status).to.equal(200);
      expect(response.body.bio).to.equal("Updated bio");
      expect(response.body.interests).to.deep.equal(["Coffee", "Running"]);
    });

    it("returns 403 when updating another user", async function () {
      const response = await request(app)
        .patch("/api/users/user-jordan")
        .set("Mock-User-Id", "user-alex")
        .send({ bio: "Updated bio" });

      expect(response.status).to.equal(403);
      expect(response.body.error.code).to.equal("FORBIDDEN");
    });

    it("returns 404 for a user that does not exist", async function () {
      const response = await request(app)
        .patch("/api/users/user-nobody")
        .set("Mock-User-Id", "user-alex")
        .send({ bio: "Updated bio" });

      expect(response.status).to.equal(404);
      expect(response.body.error.code).to.equal("NOT_FOUND");
    });

    it("returns 400 for an interest that is not on the shared list", async function () {
      const response = await request(app)
        .patch("/api/users/user-alex")
        .set("Mock-User-Id", "user-alex")
        .send({ interests: ["Skydiving"] });

      expect(response.status).to.equal(400);
      expect(response.body.error.code).to.equal("VALIDATION_ERROR");
    });

    it("returns 409 when the username is already taken", async function () {
      const response = await request(app)
        .patch("/api/users/user-alex")
        .set("Mock-User-Id", "user-alex")
        .send({ username: "jordanlee" });

      expect(response.status).to.equal(409);
      expect(response.body.error.code).to.equal("DUPLICATE_USERNAME");
    });
  });

  describe("GET /api/users", function () {
    it("returns the discoverable users", async function () {
      const response = await request(app).get("/api/users");

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(6);
    });

    it("leaves out the signed in user", async function () {
      const response = await request(app)
        .get("/api/users")
        .set("Mock-User-Id", "user-alex");

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(5);
      const ids = response.body.map((person) => person.id);
      expect(ids).to.not.include("user-alex");
    });

    it("does not send private information", async function () {
      const response = await request(app).get("/api/users");

      for (const person of response.body) {
        expect(person).to.not.have.property("email");
        expect(person).to.not.have.property("credentials");
        expect(person).to.not.have.property("password");
      }
    });

    it("finds users by part of their name", async function () {
      const response = await request(app).get("/api/users").query({ search: "alex" });

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);
      expect(response.body[0].id).to.equal("user-alex");
    });

    it("finds users by username in any capital letters", async function () {
      const response = await request(app).get("/api/users").query({ search: "PriyaPatel" });

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);
      expect(response.body[0].id).to.equal("user-priya");
    });

    it("filters users by one interest", async function () {
      const response = await request(app).get("/api/users").query({ interest: "Coffee" });

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);
      expect(response.body[0].id).to.equal("user-alex");
    });

    it("filters users by interest in any capital letters", async function () {
      const response = await request(app).get("/api/users").query({ interest: "hiking" });

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(2);
    });

    it("needs every selected interest to match", async function () {
      const response = await request(app)
        .get("/api/users")
        .query({ interest: ["Hiking", "Music"] });

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);
      expect(response.body[0].id).to.equal("user-taylor");
    });

    it("combines search and interest filtering", async function () {
      const response = await request(app)
        .get("/api/users")
        .query({ search: "taylor", interest: "Games" });

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);
      expect(response.body[0].id).to.equal("user-taylor");
    });

    it("returns an empty list when search and interest do not match together", async function () {
      const response = await request(app)
        .get("/api/users")
        .query({ search: "alex", interest: "Games" });

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("returns an empty list when nothing matches", async function () {
      const response = await request(app).get("/api/users").query({ search: "zzzzz" });

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("returns 400 for an interest that is not on the shared list", async function () {
      const response = await request(app).get("/api/users").query({ interest: "Skydiving" });

      expect(response.status).to.equal(400);
      expect(response.body.error.code).to.equal("VALIDATION_ERROR");
    });
  });
});
