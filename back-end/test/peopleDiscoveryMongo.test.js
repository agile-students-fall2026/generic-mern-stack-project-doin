import { expect } from "chai";
import { app, request } from "./helpers/http.js";
import { mockEventAuthentication } from "./helpers/eventAuth.js";
import { resetStore } from "../src/data/store.js";
import User from "../src/models/User.js";

// People discovery against MongoDB (#172). User.find is stubbed, the
// same pattern the other MongoDB tests use, so the suite needs no
// running database. The stub records the filter the route builds, so
// the tests check both the query and the response shape. Sign-in
// uses the shared event authentication helper, so every request
// carries a session the real middleware checks.
describe("[Alp] MongoDB people discovery", function () {
  const originalFind = User.find;

  let auth;
  let capturedFilter;
  let results;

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

  beforeEach(function () {
    resetStore();
    auth = mockEventAuthentication(app);
    capturedFilter = undefined;
    results = [];
    User.find = async (filter) => {
      capturedFilter = filter;
      return results;
    };
  });

  afterEach(function () {
    User.find = originalFind;
    auth.restore();
  });

  it("returns the public shapes of the people the query finds", async function () {
    results = [
      makeUser(),
      makeUser({ _id: "user-jordan", name: "Jordan Lee", username: "jordanlee" }),
    ];

    const res = await request(app).get("/api/users").set("Cookie", auth.cookie("user-alex"));

    expect(res.status).to.equal(200);
    expect(res.body).to.have.lengthOf(2);
    expect(res.body[0].id).to.equal("user-alex");
    expect(res.body[0]).to.not.have.property("email");
    expect(res.body[1].username).to.equal("jordanlee");
  });

  it("only asks the database for complete profiles", async function () {
    await request(app).get("/api/users").set("Cookie", auth.cookie("user-alex"));

    expect(capturedFilter.profileComplete).to.equal(true);
  });

  it("excludes the signed in user from their own discovery", async function () {
    await request(app).get("/api/users").set("Cookie", auth.cookie("user-alex"));

    expect(capturedFilter._id).to.deep.equal({ $ne: "user-alex" });
  });

  it("searches names and usernames without worrying about capital letters", async function () {
    await request(app).get("/api/users").set("Cookie", auth.cookie("user-alex")).query({ search: "alex" });

    expect(capturedFilter.$or).to.have.lengthOf(2);
    expect(capturedFilter.$or[0].name.$regex).to.equal("alex");
    expect(capturedFilter.$or[0].name.$options).to.equal("i");
    expect(capturedFilter.$or[1].username.$regex).to.equal("alex");
  });

  it("matches part of a display label while preserving name search and selected interests", async function () {
    const res = await request(app).get("/api/users").set("Cookie", auth.cookie("user-alex"))
      .query({ search: "  & CONVERSATION  ", interest: ["Coffee", "Hiking"] });

    expect(res.status).to.equal(200);
    expect(capturedFilter.$or).to.deep.include({ interests: { $in: ["Coffee"] } });
    expect(capturedFilter.$or).to.deep.include({ name: { $regex: "& CONVERSATION", $options: "i" } });
    expect(capturedFilter.interests).to.deep.equal({ $all: ["Coffee", "Hiking"] });
  });

  for (const [search, stored] of [["gAmEs", "Games"], ["gAmInG", "Games"],
    ["mOvIeS", "Movies"], ["mOvIe NiGhTs", "Movies"]]) {
    it(`finds the ${stored} interest when searching for ${search}`, async function () {
      const res = await request(app).get("/api/users").set("Cookie", auth.cookie("user-alex"))
        .query({ search });

      expect(res.status).to.equal(200);
      expect(capturedFilter.$or).to.deep.include({ interests: { $in: [stored] } });
    });
  }

  it("requires every selected interest to match", async function () {
    await request(app).get("/api/users").set("Cookie", auth.cookie("user-alex")).query({ interest: ["Coffee", "Hiking"] });

    expect(capturedFilter.interests).to.deep.equal({ $all: ["Coffee", "Hiking"] });
  });

  it("returns an empty list when nobody matches", async function () {
    const res = await request(app).get("/api/users").set("Cookie", auth.cookie("user-alex")).query({ search: "nobody" });

    expect(res.status).to.equal(200);
    expect(res.body).to.deep.equal([]);
  });

  it("returns 400 for an interest that is not on the shared list", async function () {
    const res = await request(app).get("/api/users").set("Cookie", auth.cookie("user-alex")).query({ interest: "Skydiving" });

    expect(res.status).to.equal(400);
    expect(res.body.error.code).to.equal("VALIDATION_ERROR");
    expect(capturedFilter).to.equal(undefined);
  });
});
