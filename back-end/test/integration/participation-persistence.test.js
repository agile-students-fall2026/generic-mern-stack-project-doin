
import { expect } from "chai";
import request from "supertest";

import User from "../../src/models/User.js";
import Event from "../../src/models/Event.js";
import Session from "../../src/models/Session.js";
import ConnectionRequest from "../../src/models/ConnectionRequest.js";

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

describe("[Maurice] Participation Persistence Integration", function () {
  this.timeout(60000);

  let connection;
  let app;

  let host;
  let guest;

  let hostSession;
  let guestSession;

  let event;

  before(async () => {
    connection = await connectTestDatabase();

    await User.init();
    await Event.init();
    await Session.init();
    await ConnectionRequest.init();

    app = createIntegrationApp();
  });

  beforeEach(async () => {
    await clearTestDatabase();

    host = await createAuthenticatedTestUser({
      name: "Persistence Host",
    });

    guest = await createAuthenticatedTestUser({
      name: "Persistence Guest",
    });

    hostSession = await createTestSession(
      Session,
      host._id
    );

    guestSession = await createTestSession(
      Session,
      guest._id
    );

    event = await Event.create({
      title: "Persistence Test Event",
      description: "Testing database reconnections",
      date: "2030-06-10",
      startTime: "15:00",
      endTime: "17:00",
      timezone: "America/New_York",
      location: "New York",
      category: "Sports",
      organizerId: host._id,
      attendeeIds: [],
      capacity: 5,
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

  async function reconnectDatabase() {
    const previousClient = connection.getClient();

    await disconnectTestDatabase();

    expect(connection.readyState).to.equal(0);

    connection = await connectTestDatabase();

    expect(connection.readyState).to.equal(1);

    expect(connection.getClient())
      .not.to.equal(previousClient);

    app = createIntegrationApp();
  }

  function joinEvent() {
    return authenticateRequest(
      request(app).post(
        `/api/events/${event._id}/rsvp`
      ),
      guestSession
    );
  }

  function leaveEvent() {
    return authenticateRequest(
      request(app).delete(
        `/api/events/${event._id}/rsvp`
      ),
      guestSession
    );
  }

  function getEvents(userId, session, type) {
    return authenticateRequest(
      request(app).get(
        `/api/users/${userId}/events?type=${type}`
      ),
      session
    );
  }

  function getConnections(userId, session) {
    return authenticateRequest(
      request(app).get(
        `/api/users/${userId}/connections`
      ),
      session
    );
  }

  function getRequests(userId, session) {
    return authenticateRequest(
      request(app).get(
        `/api/users/${userId}/connection-requests`
      ),
      session
    );
  }

  async function createPendingRequest() {
    const response = await authenticateRequest(
      request(app).post(
        "/api/connections/requests"
      ),
      hostSession
    ).send({
      recipientId: guest._id,
    });

    expect(response.status).to.equal(201);

    return response.body.id;
  }

  async function acceptRequest(requestId) {
    const response = await authenticateRequest(
      request(app).patch(
        `/api/connections/requests/${requestId}`
      ),
      guestSession
    ).send({
      status: "accepted",
    });

    expect(response.status).to.equal(200);
  }

  describe("Event participation persistence", () => {
    it("preserves RSVP attendance across database reconnections", async () => {
      expect((await joinEvent()).status)
        .to.equal(200);

      await reconnectDatabase();

      const stored = await Event.findById(
        event._id
      );

      expect(stored.attendeeIds)
        .to.deep.equal([guest._id]);

      const duplicate = await joinEvent();

      expect(duplicate.status).to.equal(409);

      expect(duplicate.body.error.code)
        .to.equal("ALREADY_REGISTERED");
    });

    it("preserves leave operations across database reconnections", async () => {
      expect((await joinEvent()).status)
        .to.equal(200);

      expect((await leaveEvent()).status)
        .to.equal(200);

      await reconnectDatabase();

      const stored = await Event.findById(
        event._id
      );

      expect(stored.attendeeIds)
        .to.deep.equal([]);

      const joined = await getEvents(
        guest._id,
        guestSession,
        "joined"
      );

      expect(joined.status).to.equal(200);
      expect(joined.body).to.deep.equal([]);
    });

    it("preserves joined and hosted events across reconnections", async () => {
      expect((await joinEvent()).status)
        .to.equal(200);

      await reconnectDatabase();

      const hosting = await getEvents(
        host._id,
        hostSession,
        "hosting"
      );

      const joined = await getEvents(
        guest._id,
        guestSession,
        "joined"
      );

      expect(hosting.status).to.equal(200);
      expect(joined.status).to.equal(200);

      expect(hosting.body.map(item => item.id))
        .to.deep.equal([event._id]);

      expect(joined.body.map(item => item.id))
        .to.deep.equal([event._id]);
    });
  });

  describe("Connection persistence", () => {
    it("preserves pending connection requests across reconnections", async () => {
      const requestId = await createPendingRequest();

      await reconnectDatabase();

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("pending");

      const outgoing = await getRequests(
        host._id,
        hostSession
      );

      const incoming = await getRequests(
        guest._id,
        guestSession
      );

      expect(outgoing.status).to.equal(200);
      expect(incoming.status).to.equal(200);

      expect(outgoing.body.map(item => item.id))
        .to.deep.equal([requestId]);

      expect(incoming.body.map(item => item.id))
        .to.deep.equal([requestId]);
    });

    it("preserves accepted connections for both users across reconnections", async () => {
      const requestId = await createPendingRequest();

      await acceptRequest(requestId);

      await reconnectDatabase();

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("accepted");

      const hostConnections = await getConnections(
        host._id,
        hostSession
      );

      const guestConnections = await getConnections(
        guest._id,
        guestSession
      );

      expect(hostConnections.status).to.equal(200);
      expect(guestConnections.status).to.equal(200);

      expect(hostConnections.body.map(user => user.id))
        .to.deep.equal([guest._id]);

      expect(guestConnections.body.map(user => user.id))
        .to.deep.equal([host._id]);
    });

    it("preserves disconnected relationships across reconnections", async () => {
      const requestId = await createPendingRequest();

      await acceptRequest(requestId);

      const disconnected = await authenticateRequest(
        request(app).delete(
          `/api/users/${host._id}/connections/${guest._id}`
        ),
        hostSession
      );

      expect(disconnected.status).to.equal(204);

      await reconnectDatabase();

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("disconnected");

      const hostConnections = await getConnections(
        host._id,
        hostSession
      );

      const guestConnections = await getConnections(
        guest._id,
        guestSession
      );

      expect(hostConnections.status).to.equal(200);
      expect(guestConnections.status).to.equal(200);

      expect(hostConnections.body).to.deep.equal([]);
      expect(guestConnections.body).to.deep.equal([]);

      const newRequest = await createPendingRequest();

      expect(newRequest).not.to.equal(requestId);
    });
  });

  describe("Cross-feature persistence", () => {
    it("preserves participation, connections, and JWT sessions together", async () => {
      expect((await joinEvent()).status)
        .to.equal(200);

      const requestId = await createPendingRequest();

      await acceptRequest(requestId);

      await reconnectDatabase();

      const joined = await getEvents(
        guest._id,
        guestSession,
        "joined"
      );

      const hosting = await getEvents(
        host._id,
        hostSession,
        "hosting"
      );

      const connections = await getConnections(
        guest._id,
        guestSession
      );

      expect(joined.status).to.equal(200);
      expect(hosting.status).to.equal(200);
      expect(connections.status).to.equal(200);

      expect(joined.body.map(item => item.id))
        .to.deep.equal([event._id]);

      expect(hosting.body.map(item => item.id))
        .to.deep.equal([event._id]);

      expect(connections.body.map(user => user.id))
        .to.deep.equal([host._id]);

      expect((await leaveEvent()).status)
        .to.equal(200);

      await reconnectDatabase();

      const finalEvents = await getEvents(
        guest._id,
        guestSession,
        "joined"
      );

      const finalConnections = await getConnections(
        guest._id,
        guestSession
      );

      expect(finalEvents.status).to.equal(200);
      expect(finalConnections.status).to.equal(200);

      expect(finalEvents.body).to.deep.equal([]);

      expect(finalConnections.body.map(user => user.id))
        .to.deep.equal([host._id]);
    });
  });
});
