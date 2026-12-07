import { expect } from "chai";
import request from "supertest";

import User from "../../src/models/User.js";
import Session from "../../src/models/Session.js";

import {
  connectTestDatabase,
  clearTestDatabase,
  disconnectTestDatabase,
} from "../helpers/database.js";

import {
  createTestSession,
  authenticateRequest,
} from "../helpers/auth.js";

import {
  createAuthenticatedTestUser,
} from "../helpers/fixtures.js";

import {
  createIntegrationApp,
} from "../helpers/integrationApp.js";

describe("[Maurice] Database Authentication Integration", function () {
  this.timeout(30000);

  let connection;
  let app;
  let user;
  let session;

  before(async () => {
    connection = await connectTestDatabase();

    await User.init();
    await Session.init();

    app = createIntegrationApp();
  });

  beforeEach(async () => {
    await clearTestDatabase();

    user = await createAuthenticatedTestUser();
    session = await createTestSession(Session, user._id);
  });

  after(async () => {
    try {
      if (connection?.readyState === 1) {
        await clearTestDatabase();
      }
    } finally {
      await disconnectTestDatabase();
    }
  });

  it("authenticates a user using a persistent session", async () => {
    const response = await authenticateRequest(
      request(app).get("/api/users/me"),
      session
    );

    expect(response.status).to.equal(200);
  });

  it("rejects requests without authentication", async () => {
    const response = await request(app).get("/api/users/me");

    expect(response.status).to.equal(401);
    expect(response.body.error.code).to.equal("AUTH_REQUIRED");
  });

  it("rejects revoked sessions", async () => {
    await Session.updateOne(
      { _id: session.sessionId },
      { $set: { revokedAt: new Date() } }
    );

    const response = await authenticateRequest(
      request(app).get("/api/users/me"),
      session
    );

    expect(response.status).to.equal(401);
    expect(response.body.error.code).to.equal("SESSION_REVOKED");
  });

  it("rejects deleted sessions", async () => {
    await Session.deleteOne({
      _id: session.sessionId,
    });

    const response = await authenticateRequest(
      request(app).get("/api/users/me"),
      session
    );

    expect(response.status).to.equal(401);
    expect(response.body.error.code).to.equal("INVALID_TOKEN");
  });
});