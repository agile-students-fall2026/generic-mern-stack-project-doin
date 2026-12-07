
import { expect } from "chai";
import request from "supertest";

import User from "../../src/models/User.js";
import Event from "../../src/models/Event.js";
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

describe("[Maurice] Live My Events Integration", function () {
  this.timeout(30000);

  let connection;
  let app;

  let alex;
  let jordan;
  let sam;

  let alexSession;
  let jordanSession;
  let samSession;

  let hostedEvent;
  let joinedEvent;
  let unrelatedEvent;
  let cancelledEvent;

  before(async () => {
    connection = await connectTestDatabase();

    await User.init();
    await Event.init();
    await Session.init();

    app = createIntegrationApp();
  });

  async function createEvent(overrides = {}) {
    return Event.create({
      title: "My Events Integration Test",
      description: "Testing persisted event filters",
      date: "2030-06-10",
      startTime: "15:00",
      endTime: "17:00",
      timezone: "America/New_York",
      location: "New York",
      category: "Sports",
      organizerId: alex._id,
      attendeeIds: [],
      capacity: 10,
      status: "active",
      ...overrides,
    });
  }

  beforeEach(async () => {
    await clearTestDatabase();

    alex = await createAuthenticatedTestUser({
      name: "Alex",
    });

    jordan = await createAuthenticatedTestUser({
      name: "Jordan",
    });

    sam = await createAuthenticatedTestUser({
      name: "Sam",
    });

    alexSession = await createTestSession(
      Session,
      alex._id
    );

    jordanSession = await createTestSession(
      Session,
      jordan._id
    );

    samSession = await createTestSession(
      Session,
      sam._id
    );

    hostedEvent = await createEvent({
      title: "Alex's Hosted Event",
      organizerId: alex._id,
      attendeeIds: [jordan._id],
    });

    joinedEvent = await createEvent({
      title: "Jordan's Event",
      organizerId: jordan._id,
      attendeeIds: [alex._id],
    });

    unrelatedEvent = await createEvent({
      title: "Sam's Event",
      organizerId: sam._id,
    });

    cancelledEvent = await createEvent({
      title: "Cancelled Event",
      organizerId: alex._id,
      attendeeIds: [jordan._id],
      status: "cancelled",
    });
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

  function getEvents(userId, session, type) {
    const endpoint = `/api/users/${userId}/events`;

    const url = type === undefined
      ? endpoint
      : `${endpoint}?type=${encodeURIComponent(type)}`;

    return authenticateRequest(
      request(app).get(url),
      session
    );
  }

  function getIds(response) {
    return response.body.map(event => event.id);
  }

  describe("Persisted event filtering", () => {
    it("returns persisted joined events", async () => {
      const response = await getEvents(
        alex._id,
        alexSession,
        "joined"
      );

      expect(response.status).to.equal(200);

      expect(getIds(response))
        .to.have.members([joinedEvent._id]);
    });

    it("returns persisted hosted events", async () => {
      const response = await getEvents(
        alex._id,
        alexSession,
        "hosting"
      );

      expect(response.status).to.equal(200);

      expect(getIds(response))
        .to.have.members([hostedEvent._id]);
    });

    it("returns joined and hosted events without a filter", async () => {
      const response = await getEvents(
        alex._id,
        alexSession
      );

      expect(response.status).to.equal(200);

      expect(getIds(response)).to.have.members([
        hostedEvent._id,
        joinedEvent._id,
      ]);
    });

    it("excludes unrelated events", async () => {
      const response = await getEvents(
        alex._id,
        alexSession
      );

      expect(response.status).to.equal(200);

      expect(getIds(response))
        .not.to.include(unrelatedEvent._id);
    });

    it("excludes cancelled events from every filter", async () => {
      for (const type of [
        undefined,
        "joined",
        "hosting",
      ]) {
        const hostResponse = await getEvents(
          alex._id,
          alexSession,
          type
        );

        const guestResponse = await getEvents(
          jordan._id,
          jordanSession,
          type
        );

        expect(hostResponse.status).to.equal(200);
        expect(guestResponse.status).to.equal(200);

        expect(getIds(hostResponse))
          .not.to.include(cancelledEvent._id);

        expect(getIds(guestResponse))
          .not.to.include(cancelledEvent._id);
      }
    });

    it("returns an empty array when no joined events exist", async () => {
      const response = await getEvents(
        sam._id,
        samSession,
        "joined"
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("places legacy organizer attendance under Hosting but not Joined", async () => {
      await Event.collection.updateOne(
        { _id: hostedEvent._id },
        {
          $set: {
            attendeeIds: [alex._id, jordan._id],
          },
        }
      );

      const hosting = await getEvents(
        alex._id,
        alexSession,
        "hosting"
      );

      const joined = await getEvents(
        alex._id,
        alexSession,
        "joined"
      );

      expect(hosting.status).to.equal(200);
      expect(joined.status).to.equal(200);

      expect(getIds(hosting))
        .to.include(hostedEvent._id);

      expect(getIds(joined))
        .not.to.include(hostedEvent._id);

      expect(hosting.body[0].attendeeIds)
        .to.deep.equal([jordan._id]);
    });
  });

  describe("Authentication and authorization", () => {
    it("rejects unauthenticated My Events requests", async () => {
      const response = await request(app)
        .get(`/api/users/${alex._id}/events`);

      expect(response.status).to.equal(401);

      expect(response.body.error.code)
        .to.equal("AUTH_REQUIRED");
    });

    it("rejects legacy mock identity headers", async () => {
      const response = await request(app)
        .get(`/api/users/${alex._id}/events`)
        .set("Mock-User-Id", alex._id);

      expect(response.status).to.equal(401);
    });

    it("prevents access to another user's events", async () => {
      const response = await getEvents(
        alex._id,
        jordanSession
      );

      expect(response.status).to.equal(403);

      expect(response.body.error.code)
        .to.equal("FORBIDDEN");
    });

    it("rejects invalid event filters", async () => {
      const response = await getEvents(
        alex._id,
        alexSession,
        "invalid"
      );

      expect(response.status).to.equal(400);

      expect(response.body.error.code)
        .to.equal("VALIDATION_ERROR");
    });

    it("does not expose internal database fields", async () => {
      const response = await getEvents(
        alex._id,
        alexSession
      );

      expect(response.status).to.equal(200);
      expect(response.body).not.to.be.empty;

      for (const event of response.body) {
        expect(event).to.have.property("id");
        expect(event).not.to.have.property("_id");
        expect(event).not.to.have.property("__v");
      }
    });
  });

  describe("Cross-feature participation consistency", () => {
    it("reflects successful RSVP and leave operations", async () => {
      const path =
        `/api/events/${unrelatedEvent._id}/rsvp`;

      const before = await getEvents(
        alex._id,
        alexSession,
        "joined"
      );

      expect(before.status).to.equal(200);

      expect(getIds(before))
        .not.to.include(unrelatedEvent._id);

      const joined = await authenticateRequest(
        request(app).post(path),
        alexSession
      );

      expect(joined.status).to.equal(200);

      const afterJoin = await getEvents(
        alex._id,
        alexSession,
        "joined"
      );

      expect(afterJoin.status).to.equal(200);

      expect(getIds(afterJoin))
        .to.include(unrelatedEvent._id);

      const left = await authenticateRequest(
        request(app).delete(path),
        alexSession
      );

      expect(left.status).to.equal(200);

      const afterLeave = await getEvents(
        alex._id,
        alexSession,
        "joined"
      );

      expect(afterLeave.status).to.equal(200);

      expect(getIds(afterLeave))
        .not.to.include(unrelatedEvent._id);
    });

    it("preserves hosted events after a guest leaves", async () => {
      const response = await authenticateRequest(
        request(app).delete(
          `/api/events/${hostedEvent._id}/rsvp`
        ),
        jordanSession
      );

      expect(response.status).to.equal(200);

      const hosting = await getEvents(
        alex._id,
        alexSession,
        "hosting"
      );

      expect(hosting.status).to.equal(200);

      expect(getIds(hosting))
        .to.include(hostedEvent._id);

      expect(hosting.body[0].attendeeIds)
        .to.deep.equal([]);
    });

    it("reflects persisted event cancellation", async () => {
      await Event.updateOne(
        { _id: hostedEvent._id },
        { $set: { status: "cancelled" } }
      );

      const hosting = await getEvents(
        alex._id,
        alexSession,
        "hosting"
      );

      const joined = await getEvents(
        jordan._id,
        jordanSession,
        "joined"
      );

      expect(hosting.status).to.equal(200);
      expect(joined.status).to.equal(200);

      expect(getIds(hosting))
        .not.to.include(hostedEvent._id);

      expect(getIds(joined))
        .not.to.include(hostedEvent._id);
    });
  });
});
