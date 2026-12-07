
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

describe("[Maurice] Live RSVP Integration", function () {
  this.timeout(30000);

  let app;
  let connection;

  let host;
  let guest;
  let secondGuest;

  let hostSession;
  let guestSession;
  let secondGuestSession;

  let event;

  before(async () => {
    connection = await connectTestDatabase();

    await User.init();
    await Event.init();
    await Session.init();

    app = createIntegrationApp();
  });

  beforeEach(async () => {
    await clearTestDatabase();

    host = await createAuthenticatedTestUser({
      name: "Event Host",
    });

    guest = await createAuthenticatedTestUser({
      name: "First Guest",
    });

    secondGuest = await createAuthenticatedTestUser({
      name: "Second Guest",
    });

    hostSession = await createTestSession(
      Session,
      host._id
    );

    guestSession = await createTestSession(
      Session,
      guest._id
    );

    secondGuestSession = await createTestSession(
      Session,
      secondGuest._id
    );

    event = await Event.create({
      title: "Integration Test Event",
      description: "Testing persistent event attendance",
      date: "2030-06-10",
      startTime: "15:00",
      endTime: "17:00",
      timezone: "America/New_York",
      location: "New York",
      category: "Sports",
      organizerId: host._id,
      attendeeIds: [],
      capacity: 2,
      status: "active",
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

  function join(session, eventId = event._id) {
    return authenticateRequest(
      request(app).post(`/api/events/${eventId}/rsvp`),
      session
    );
  }

  function leave(session, eventId = event._id) {
    return authenticateRequest(
      request(app).delete(`/api/events/${eventId}/rsvp`),
      session
    );
  }

  async function getStoredEvent() {
    return Event.findById(event._id);
  }

  describe("RSVP persistence", () => {
    it("persists a successful RSVP in MongoDB", async () => {
      const response = await join(guestSession);

      expect(response.status).to.equal(200);

      expect(response.body.attendeeIds)
        .to.include(guest._id);

      const stored = await getStoredEvent();

      expect(stored.attendeeIds)
        .to.deep.equal([guest._id]);
    });

    it("prevents duplicate registrations", async () => {
      expect((await join(guestSession)).status)
        .to.equal(200);

      const duplicate = await join(guestSession);

      expect(duplicate.status).to.equal(409);

      expect(duplicate.body.error.code)
        .to.equal("ALREADY_REGISTERED");

      const stored = await getStoredEvent();

      expect(stored.attendeeIds)
        .to.deep.equal([guest._id]);
    });

    it("prevents joining a full event", async () => {
      await Event.updateOne(
        { _id: event._id },
        {
          $set: {
            capacity: 1,
            attendeeIds: [secondGuest._id],
          },
        }
      );

      const response = await join(guestSession);

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("EVENT_FULL");

      const stored = await getStoredEvent();

      expect(stored.attendeeIds)
        .to.deep.equal([secondGuest._id]);
    });

    it("prevents joining a cancelled event", async () => {
      await Event.updateOne(
        { _id: event._id },
        { $set: { status: "cancelled" } }
      );

      const response = await join(guestSession);

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("EVENT_UNAVAILABLE");

      expect((await getStoredEvent()).attendeeIds)
        .to.deep.equal([]);
    });
  });

  describe("Leave persistence", () => {
    it("removes a guest from the persisted event", async () => {
      await join(guestSession);
      await join(secondGuestSession);

      const response = await leave(guestSession);

      expect(response.status).to.equal(200);

      const stored = await getStoredEvent();

      expect(stored.attendeeIds)
        .to.deep.equal([secondGuest._id]);
    });

    it("rejects leaving without an existing RSVP", async () => {
      const response = await leave(guestSession);

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("NOT_REGISTERED");
    });

    it("allows guests to leave cancelled events", async () => {
      await join(guestSession);

      await Event.updateOne(
        { _id: event._id },
        { $set: { status: "cancelled" } }
      );

      const response = await leave(guestSession);

      expect(response.status).to.equal(200);

      expect((await getStoredEvent()).attendeeIds)
        .to.deep.equal([]);
    });

    it("allows another guest to claim a released spot", async () => {
      await Event.updateOne(
        { _id: event._id },
        { $set: { capacity: 1 } }
      );

      expect((await join(guestSession)).status)
        .to.equal(200);

      expect((await leave(guestSession)).status)
        .to.equal(200);

      expect((await join(secondGuestSession)).status)
        .to.equal(200);

      expect((await getStoredEvent()).attendeeIds)
        .to.deep.equal([secondGuest._id]);
    });
  });

  describe("Authentication and authorization", () => {
    it("prevents the organizer from joining as a guest", async () => {
      const response = await join(hostSession);

      expect(response.status).to.equal(403);

      expect(response.body.error.code)
        .to.equal("ORGANIZER_CANNOT_RSVP");

      expect((await getStoredEvent()).attendeeIds)
        .to.deep.equal([]);
    });

    it("prevents the organizer from leaving as a guest", async () => {
      const response = await leave(hostSession);

      expect(response.status).to.equal(403);

      expect(response.body.error.code)
        .to.equal("ORGANIZER_CANNOT_RSVP");
    });

    it("rejects RSVP requests without JWT authentication", async () => {
      const response = await request(app)
        .post(`/api/events/${event._id}/rsvp`)
        .set(
          "Origin",
          process.env.APP_ALLOWED_ORIGINS.split(",")[0].trim()
        );

      expect(response.status).to.equal(401);

      expect((await getStoredEvent()).attendeeIds)
        .to.deep.equal([]);
    });

    it("rejects legacy mock identity authentication", async () => {
      const response = await request(app)
        .post(`/api/events/${event._id}/rsvp`)
        .set("Mock-User-Id", guest._id)
        .set(
          "Origin",
          process.env.APP_ALLOWED_ORIGINS.split(",")[0].trim()
        );

      expect(response.status).to.equal(401);

      expect((await getStoredEvent()).attendeeIds)
        .to.deep.equal([]);
    });

it("rejects unauthenticated leave requests without removing existing attendees", async () => {
  const joined = await join(guestSession);

  expect(joined.status).to.equal(200);

  const response = await request(app)
    .delete(`/api/events/${event._id}/rsvp`)
    .set(
      "Origin",
      process.env.APP_ALLOWED_ORIGINS
        .split(",")[0].trim()
    );

  expect(response.status).to.equal(401);

  expect(response.body.error.code)
    .to.equal("AUTH_REQUIRED");

  const stored = await getStoredEvent();

  expect(stored.attendeeIds)
    .to.deep.equal([guest._id]);
});

  });

  describe("Concurrent attendance operations", () => {
    it("allows only one guest to claim the final spot", async () => {
      await Event.updateOne(
        { _id: event._id },
        { $set: { capacity: 1 } }
      );

      const responses = await Promise.all([
        join(guestSession),
        join(secondGuestSession),
      ]);

      expect(
        responses.map(response => response.status).sort()
      ).to.deep.equal([200, 409]);

      const rejected = responses.find(
        response => response.status === 409
      );

      expect(rejected.body.error.code)
        .to.equal("EVENT_FULL");

      const stored = await getStoredEvent();

      expect(stored.attendeeIds).to.have.lengthOf(1);
    });

    it("prevents concurrent duplicate RSVPs", async () => {
      const responses = await Promise.all([
        join(guestSession),
        join(guestSession),
      ]);

      expect(
        responses.map(response => response.status).sort()
      ).to.deep.equal([200, 409]);

      const rejected = responses.find(
        response => response.status === 409
      );

      expect(rejected.body.error.code)
        .to.equal("ALREADY_REGISTERED");

      expect((await getStoredEvent()).attendeeIds)
        .to.deep.equal([guest._id]);
    });

    it("prevents duplicate concurrent leave operations", async () => {
      await join(guestSession);

      const responses = await Promise.all([
        leave(guestSession),
        leave(guestSession),
      ]);

      expect(
        responses.map(response => response.status).sort()
      ).to.deep.equal([200, 409]);

      const rejected = responses.find(
        response => response.status === 409
      );

      expect(rejected.body.error.code)
        .to.equal("NOT_REGISTERED");

      expect((await getStoredEvent()).attendeeIds)
        .to.deep.equal([]);
    });

    it("excludes legacy organizer entries from guest capacity", async () => {
      await Event.collection.updateOne(
        { _id: event._id },
        {
          $set: {
            capacity: 1,
            attendeeIds: [host._id],
          },
        }
      );

      const response = await join(guestSession);

      expect(response.status).to.equal(200);

      expect(response.body.attendeeIds)
        .to.deep.equal([guest._id]);

      const stored = await getStoredEvent();

      const guests = stored.attendeeIds.filter(
        id => id !== stored.organizerId
      );

      expect(guests).to.deep.equal([guest._id]);

      const rejected = await join(secondGuestSession);

      expect(rejected.status).to.equal(409);

      expect(rejected.body.error.code)
        .to.equal("EVENT_FULL");
    });
  });

it("preserves consistent event state during concurrent RSVP and cancellation", async () => {
  const [rsvp, cancellation] = await Promise.all([
    join(guestSession),

    authenticateRequest(
      request(app).delete(`/api/events/${event._id}`),
      hostSession
    ),
  ]);

  expect(cancellation.status).to.equal(200);
  expect(rsvp.status).to.be.oneOf([200, 409]);

  const stored = await getStoredEvent();

  expect(stored.status).to.equal("cancelled");
  expect(stored.capacity).to.equal(event.capacity);

  if (rsvp.status === 200) {
    // RSVP completed before cancellation.
    expect(stored.attendeeIds)
      .to.deep.equal([guest._id]);
  } else {
    // Cancellation completed before RSVP.
    expect(rsvp.body.error.code)
      .to.equal("EVENT_UNAVAILABLE");

    expect(stored.attendeeIds)
      .to.deep.equal([]);
  }

  // No new guests can join after cancellation.
  const lateRsvp = await join(secondGuestSession);

  expect(lateRsvp.status).to.equal(409);
  expect(lateRsvp.body.error.code)
    .to.equal("EVENT_UNAVAILABLE");

  const finalEvent = await getStoredEvent();

  expect(finalEvent.status).to.equal("cancelled");
  expect(finalEvent.attendeeIds)
    .to.deep.equal(stored.attendeeIds);
});

});
