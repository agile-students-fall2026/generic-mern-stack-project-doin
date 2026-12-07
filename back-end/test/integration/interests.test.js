import { expect } from "chai";
import request from "supertest";
import Session from "../../src/models/Session.js";
import User from "../../src/models/User.js";
import { authenticateRequest, createTestSession } from "../helpers/auth.js";
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from "../helpers/database.js";
import { createAuthenticatedTestUser } from "../helpers/fixtures.js";
import { createIntegrationApp } from "../helpers/integrationApp.js";

describe("[Alpartun] Interests and Onboarding Integration", function () {
  this.timeout(30000);

  const credentials = { email: "onboarding@example.test", password: "Strong123!" };
  let connection;
  let app;
  let account;
  let interestsPath;
  let session;

  before(async () => {
    connection = await connectTestDatabase();
    await Promise.all([User.init(), Session.init()]);
    app = createIntegrationApp();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    const registration = await post("/api/auth/register", { name: "Onboarding Member", ...credentials }, { cookie: "" })
      .expect(201);
    account = registration.body;
    interestsPath = `/api/users/${account.id}/interests`;
    session = { cookie: registration.headers["set-cookie"][0].split(";")[0] };
  });

  after(async () => {
    try {
      if (connection?.readyState === 1) await clearTestDatabase();
    } finally {
      await disconnectTestDatabase();
    }
  });

  function post(path, body, identity = session) {
    return authenticateRequest(request(app).post(path), identity).send(body);
  }

  it("preserves normalized interests, profile fields and login across a database reconnection", async () => {
    const catalog = await request(app).get("/api/interests").expect(200);
    expect(catalog.body).to.deep.equal([
      "Coffee", "Running", "Art", "Movies", "Food", "Music", "Study", "Games", "Sports", "Hiking",
    ]);

    const selected = await post(interestsPath, {
      interests: [" Arts ", "Gaming", "Music", "Art"], name: "Ignored", profileComplete: true,
    }).expect(200);
    const interests = ["Art", "Games", "Music"];
    expect(selected.body).to.deep.equal({ ...account, interests });

    const fields = { username: "outdoors", bio: "Trail runner", location: "New York", imageUrl: "/static/avatar.png" };
    const profile = { ...account, ...fields, interests, profileComplete: true };
    const completed = await post("/api/profiles", { ...fields, username: " outdoors ", bio: " Trail runner " }).expect(200);
    expect(completed.body).to.deep.equal(profile);

    const originalClient = connection.getClient();
    await disconnectTestDatabase();
    connection = await connectTestDatabase();
    expect(connection.getClient() === originalClient, "connected with a new MongoDB client").to.equal(false);
    app = createIntegrationApp();

    const restored = await authenticateRequest(request(app).get("/api/users/me"), session).expect(200);
    const loggedIn = await post("/api/auth/login", credentials, { cookie: "" }).expect(200);
    expect(restored.body).to.deep.equal(profile);
    expect(loggedIn.body).to.deep.equal(profile);
    const saved = await User.findById(account.id).select("+email").lean();
    expect(saved).to.include({ ...fields, email: credentials.email, profileComplete: true });
    expect(saved.interests).to.deep.equal(interests);
    expect(await User.countDocuments()).to.equal(1);
  });

  it("persists skipping and clearing interests and completes profile setup with an empty selection", async () => {
    const skipped = await post(interestsPath, { interests: [] }).expect(200);
    expect(skipped.body).to.deep.equal(account);
    await post(interestsPath, { interests: ["Coffee"] }).expect(200);
    const cleared = await post(interestsPath, { interests: [] }).expect(200);
    expect(cleared.body.interests).to.deep.equal([]);

    const completed = await post("/api/profiles", { username: "skipinterests" }).expect(200);
    expect(completed.body).to.deep.equal({ ...account, username: "skipinterests", profileComplete: true });
    const saved = await User.findById(account.id).lean();
    expect(saved.interests).to.deep.equal([]);
    expect(saved.profileComplete).to.equal(true);
  });

  it("leaves both accounts unchanged after invalid, unauthenticated and cross-user requests", async () => {
    const other = await createAuthenticatedTestUser({ username: "claimedname" });
    const otherSession = await createTestSession(Session, other.id);
    await post(interestsPath, { interests: ["Coffee", "Hiking"] }).expect(200);
    await post("/api/profiles", { username: "ownprofile", bio: "Saved bio" }).expect(200);
    const readAccounts = () => User.find().sort("_id").select("+email +credentials").lean();
    const before = await readAccounts();

    const invalid = await post(interestsPath, { interests: ["Music", "Swimming"] }).expect(400);
    expect(invalid.body.error.code).to.equal("VALIDATION_ERROR");
    const invalidProfile = await post("/api/profiles", { bio: "Should not save" }).expect(400);
    expect(invalidProfile.body.error.code).to.equal("VALIDATION_ERROR");
    const duplicate = await post("/api/profiles", { username: "ClaimedName", bio: "Should not save" }).expect(409);
    expect(duplicate.body.error.code).to.equal("DUPLICATE_USERNAME");

    for (const [path, body] of [
      [interestsPath, { interests: ["Music"], userId: account.id }],
      ["/api/profiles", { username: "unauthorized", userId: account.id }],
    ]) {
      const denied = await post(path, body, { cookie: "" }).set("Mock-User-Id", account.id).expect(401);
      expect(denied.body.error.code).to.equal("AUTH_REQUIRED");
    }
    const forbidden = await post(interestsPath, { interests: ["Music"], userId: account.id }, otherSession)
      .set("Mock-User-Id", account.id).expect(403);
    expect(forbidden.body.error.code).to.equal("FORBIDDEN");
    expect(await readAccounts()).to.deep.equal(before);
  });
});
