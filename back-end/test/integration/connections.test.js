
import { expect } from "chai";
import request from "supertest";

import User from "../../src/models/User.js";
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

import {
  createPairKey,
} from "../../src/shared/connectionFields.js";

describe("[Maurice] Live Connections Integration", function () {
  this.timeout(30000);

  let app;
  let connection;

  let alex;
  let jordan;
  let sam;

  let alexSession;
  let jordanSession;
  let samSession;

  before(async () => {
    connection = await connectTestDatabase();

    await User.init();
    await Session.init();
    await ConnectionRequest.init();

    app = createIntegrationApp();
  });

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

  function sendRequest(session, recipientId) {
    return authenticateRequest(
      request(app).post("/api/connections/requests"),
      session
    ).send({ recipientId });
  }

  function updateRequest(session, requestId, status) {
    return authenticateRequest(
      request(app).patch(
        `/api/connections/requests/${requestId}`
      ),
      session
    ).send({ status });
  }

  function getRequests(session, userId) {
    return authenticateRequest(
      request(app).get(
        `/api/users/${userId}/connection-requests`
      ),
      session
    );
  }

  function getConnections(session, userId) {
    return authenticateRequest(
      request(app).get(
        `/api/users/${userId}/connections`
      ),
      session
    );
  }

  function disconnect(session, userId, personId) {
    return authenticateRequest(
      request(app).delete(
        `/api/users/${userId}/connections/${personId}`
      ),
      session
    );
  }

  async function createPendingRequest() {
    const response = await sendRequest(
      alexSession,
      jordan._id
    );

    expect(response.status).to.equal(201);

    return response.body.id;
  }

  async function createAcceptedConnection() {
    const requestId = await createPendingRequest();

    const response = await updateRequest(
      jordanSession,
      requestId,
      "accepted"
    );

    expect(response.status).to.equal(200);

    return requestId;
  }

  async function countActiveRelationships() {
    return ConnectionRequest.countDocuments({
      pairKey: createPairKey(alex._id, jordan._id),
      status: {
        $in: ["pending", "accepted"],
      },
    });
  }

async function assertInactiveRelationship(requestId, expectedStatus) {
  const outgoing = await getRequests(
    alexSession,
    alex._id
  );

  const incoming = await getRequests(
    jordanSession,
    jordan._id
  );

  expect(outgoing.status).to.equal(200);
  expect(incoming.status).to.equal(200);

  expect(outgoing.body).to.deep.equal([]);
  expect(incoming.body).to.deep.equal([]);

  const alexConnections = await getConnections(
    alexSession,
    alex._id
  );

  const jordanConnections = await getConnections(
    jordanSession,
    jordan._id
  );

  expect(alexConnections.status).to.equal(200);
  expect(jordanConnections.status).to.equal(200);

  expect(alexConnections.body).to.deep.equal([]);
  expect(jordanConnections.body).to.deep.equal([]);

  expect(await countActiveRelationships())
    .to.equal(0);

  // Terminal requests cannot transition again.
  const transitions = [
    [jordanSession, "accepted"],
    [jordanSession, "declined"],
    [alexSession, "cancelled"],
  ];

  for (const [session, status] of transitions) {
    const response = await updateRequest(
      session,
      requestId,
      status
    );

    expect(response.status).to.equal(409);
    expect(response.body.error.code)
      .to.equal("INVALID_TRANSITION");
  }

  const stored = await ConnectionRequest.findById(
    requestId
  );

  expect(stored.status).to.equal(expectedStatus);
}


  describe("Connection request creation", () => {
    it("persists a pending connection request", async () => {
      const requestId = await createPendingRequest();

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored).not.to.equal(null);
      expect(stored.senderId).to.equal(alex._id);
      expect(stored.recipientId).to.equal(jordan._id);
      expect(stored.status).to.equal("pending");

      expect(stored.pairKey).to.equal(
        createPairKey(alex._id, jordan._id)
      );
    });

    it("rejects duplicate pending requests", async () => {
      await createPendingRequest();

      const response = await sendRequest(
        alexSession,
        jordan._id
      );

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("REQUEST_ALREADY_PENDING");

      expect(await countActiveRelationships())
        .to.equal(1);
    });

    it("rejects reverse-direction pending requests", async () => {
      await createPendingRequest();

      const response = await sendRequest(
        jordanSession,
        alex._id
      );

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("REQUEST_ALREADY_PENDING");

      expect(await countActiveRelationships())
        .to.equal(1);
    });

    it("rejects requests between already connected users", async () => {
      await createAcceptedConnection();

      const response = await sendRequest(
        jordanSession,
        alex._id
      );

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("ALREADY_CONNECTED");

      expect(await countActiveRelationships())
        .to.equal(1);
    });

    it("rejects requests to yourself", async () => {
      const response = await sendRequest(
        alexSession,
        alex._id
      );

      expect(response.status).to.equal(400);

      expect(await ConnectionRequest.countDocuments())
        .to.equal(0);
    });

    it("rejects requests to nonexistent users", async () => {
      const response = await sendRequest(
        alexSession,
        "user-nonexistent"
      );

      expect(response.status).to.equal(404);

      expect(await ConnectionRequest.countDocuments())
        .to.equal(0);
    });

    it("rejects missing recipient identifiers", async () => {
      const response = await authenticateRequest(
        request(app).post("/api/connections/requests"),
        alexSession
      ).send({});

      expect(response.status).to.equal(400);

      expect(await ConnectionRequest.countDocuments())
        .to.equal(0);
    });

    it("derives sender identity from JWT authentication", async () => {
      const response = await authenticateRequest(
        request(app).post("/api/connections/requests"),
        alexSession
      ).send({
        senderId: sam._id,
        recipientId: jordan._id,
      });

      expect(response.status).to.equal(201);

      const stored = await ConnectionRequest.findById(
        response.body.id
      );

      expect(stored.senderId).to.equal(alex._id);
    });
  });

  describe("Pending request visibility", () => {
    it("returns pending requests to both participants", async () => {
      const requestId = await createPendingRequest();

      const outgoing = await getRequests(
        alexSession,
        alex._id
      );

      const incoming = await getRequests(
        jordanSession,
        jordan._id
      );

      expect(outgoing.status).to.equal(200);
      expect(incoming.status).to.equal(200);

      expect(outgoing.body.map(item => item.id))
        .to.deep.equal([requestId]);

      expect(incoming.body.map(item => item.id))
        .to.deep.equal([requestId]);
    });

    it("does not return unrelated requests", async () => {
      await createPendingRequest();

      const response = await getRequests(
        samSession,
        sam._id
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("removes accepted requests from both pending lists", async () => {
      await createAcceptedConnection();

      const outgoing = await getRequests(
        alexSession,
        alex._id
      );

      const incoming = await getRequests(
        jordanSession,
        jordan._id
      );

      expect(outgoing.status).to.equal(200);
      expect(incoming.status).to.equal(200);

      expect(outgoing.body).to.deep.equal([]);
      expect(incoming.body).to.deep.equal([]);
    });

    it("prevents users from viewing another user's requests", async () => {
      await createPendingRequest();

      const response = await getRequests(
        samSession,
        alex._id
      );

      expect(response.status).to.equal(403);

      expect(response.body.error.code)
        .to.equal("FORBIDDEN");
    });
  });

  describe("Relationship status transitions", () => {
    it("allows the recipient to accept a request", async () => {
      const requestId = await createPendingRequest();

      const response = await updateRequest(
        jordanSession,
        requestId,
        "accepted"
      );

      expect(response.status).to.equal(200);
      expect(response.body.status).to.equal("accepted");

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("accepted");
    });

     
it("allows the recipient to decline and receive a new request", async () => {
  const requestId = await createPendingRequest();

  const response = await updateRequest(
    jordanSession,
    requestId,
    "declined"
  );

  expect(response.status).to.equal(200);
  expect(response.body.status).to.equal("declined");

  await assertInactiveRelationship(
    requestId,
    "declined"
  );

  const newRequest = await sendRequest(
    alexSession,
    jordan._id
  );

  expect(newRequest.status).to.equal(201);
  expect(newRequest.body.id).not.to.equal(requestId);
  expect(newRequest.body.status).to.equal("pending");

  expect(await countActiveRelationships())
    .to.equal(1);

  const previous = await ConnectionRequest.findById(
    requestId
  );

  expect(previous.status).to.equal("declined");
});


    

    
it("allows the sender to cancel and resend a request", async () => {
  const requestId = await createPendingRequest();

  const response = await updateRequest(
    alexSession,
    requestId,
    "cancelled"
  );

  expect(response.status).to.equal(200);
  expect(response.body.status).to.equal("cancelled");

  await assertInactiveRelationship(
    requestId,
    "cancelled"
  );

  const newRequest = await sendRequest(
    alexSession,
    jordan._id
  );

  expect(newRequest.status).to.equal(201);
  expect(newRequest.body.id).not.to.equal(requestId);
  expect(newRequest.body.status).to.equal("pending");

  expect(await countActiveRelationships())
    .to.equal(1);

  const previous = await ConnectionRequest.findById(
    requestId
  );

  expect(previous.status).to.equal("cancelled");
});


    it("prevents the sender from accepting or declining", async () => {
      const requestId = await createPendingRequest();

      for (const status of ["accepted", "declined"]) {
        const response = await updateRequest(
          alexSession,
          requestId,
          status
        );

        expect(response.status).to.equal(403);
      }

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("pending");
    });

    it("prevents the recipient from cancelling", async () => {
      const requestId = await createPendingRequest();

      const response = await updateRequest(
        jordanSession,
        requestId,
        "cancelled"
      );

      expect(response.status).to.equal(403);

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("pending");
    });

    it("prevents unrelated users from modifying requests", async () => {
      const requestId = await createPendingRequest();

      for (const status of [
        "accepted",
        "declined",
        "cancelled",
      ]) {
        const response = await updateRequest(
          samSession,
          requestId,
          status
        );

        expect(response.status).to.equal(403);
      }

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("pending");
    });

    it("rejects transitions from an accepted relationship", async () => {
      const requestId = await createAcceptedConnection();

      const response = await updateRequest(
        jordanSession,
        requestId,
        "declined"
      );

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("INVALID_TRANSITION");

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("accepted");
    });

    it("rejects unsupported request statuses", async () => {
      const requestId = await createPendingRequest();

      const response = await updateRequest(
        jordanSession,
        requestId,
        "disconnected"
      );

      expect(response.status).to.equal(400);

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("pending");
    });
  });

  describe("Accepted connections and privacy", () => {
    it("returns accepted connections to both users", async () => {
      await createAcceptedConnection();

      const alexConnections = await getConnections(
        alexSession,
        alex._id
      );

      const jordanConnections = await getConnections(
        jordanSession,
        jordan._id
      );

      expect(alexConnections.status).to.equal(200);
      expect(jordanConnections.status).to.equal(200);

      expect(alexConnections.body.map(user => user.id))
        .to.deep.equal([jordan._id]);

      expect(jordanConnections.body.map(user => user.id))
        .to.deep.equal([alex._id]);
    });

    it("does not include pending requests in accepted connections", async () => {
      await createPendingRequest();

      const response = await getConnections(
        alexSession,
        alex._id
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("prevents users from viewing another user's connections", async () => {
      await createAcceptedConnection();

      const response = await getConnections(
        samSession,
        alex._id
      );

      expect(response.status).to.equal(403);

      expect(response.body.error.code)
        .to.equal("FORBIDDEN");
    });

    it("does not expose private user or database fields", async () => {
      await createAcceptedConnection();

      const response = await getConnections(
        alexSession,
        alex._id
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);

      const user = response.body[0];

      for (const field of [
        "email",
        "credentials",
        "password",
        "_id",
        "__v",
      ]) {
        expect(user).not.to.have.property(field);
      }
    });

    it("does not expose internal relationship fields", async () => {
      const requestId = await createPendingRequest();

      const response = await getRequests(
        alexSession,
        alex._id
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);

      expect(response.body[0]).to.deep.equal({
        id: requestId,
        senderId: alex._id,
        recipientId: jordan._id,
        status: "pending",
      });
    });
  });

  describe("Disconnection and reconnection", () => {
    for (const role of ["sender", "recipient"]) {
      it(`allows the ${role} to disconnect and reconnect`, async () => {
        const requestId = await createAcceptedConnection();

        const actor = role === "sender" ? alex : jordan;
        const other = role === "sender" ? jordan : alex;

        const session = role === "sender"
          ? alexSession
          : jordanSession;

        const otherSession = role === "sender"
          ? jordanSession
          : alexSession;

        const response = await disconnect(
          session,
          actor._id,
          other._id
        );

        expect(response.status).to.equal(204);

        const stored = await ConnectionRequest.findById(
          requestId
        );

        expect(stored.status).to.equal("disconnected");

        const firstList = await getConnections(
          session,
          actor._id
        );

        const secondList = await getConnections(
          otherSession,
          other._id
        );

        expect(firstList.status).to.equal(200);
        expect(secondList.status).to.equal(200);
        expect(firstList.body).to.deep.equal([]);
        expect(secondList.body).to.deep.equal([]);

        const repeated = await disconnect(
          session,
          actor._id,
          other._id
        );

        expect(repeated.status).to.equal(404);

        const newRequest = await sendRequest(
          otherSession,
          actor._id
        );

        expect(newRequest.status).to.equal(201);
        expect(newRequest.body.id).not.to.equal(requestId);

        const accepted = await updateRequest(
          session,
          newRequest.body.id,
          "accepted"
        );

        expect(accepted.status).to.equal(200);
        expect(await countActiveRelationships()).to.equal(1);

        expect(await ConnectionRequest.countDocuments())
          .to.equal(2);
      });
    }

    it("prevents unrelated users from disconnecting a relationship", async () => {
      const requestId = await createAcceptedConnection();

      const response = await disconnect(
        samSession,
        alex._id,
        jordan._id
      );

      expect(response.status).to.equal(403);

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("accepted");
    });

    it("rejects disconnecting a pending request", async () => {
      const requestId = await createPendingRequest();

      const response = await disconnect(
        alexSession,
        alex._id,
        jordan._id
      );

      expect(response.status).to.equal(404);

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("pending");
    });
  });

  describe("Authentication requirements", () => {
    it("requires JWT authentication for all connection endpoints", async () => {
      const requestId = await createPendingRequest();

      const origin = process.env.APP_ALLOWED_ORIGINS
        .split(",")[0].trim();

      const endpoints = [
        ["post", "/api/connections/requests"],
        ["patch", `/api/connections/requests/${requestId}`],
        ["get", `/api/users/${alex._id}/connection-requests`],
        ["get", `/api/users/${alex._id}/connections`],
        ["delete", `/api/users/${alex._id}/connections/${jordan._id}`],
      ];

      for (const [method, path] of endpoints) {
        const response = await request(app)
          [method](path)
          .set("Origin", origin);

        expect(response.status).to.equal(401);
      }
    });

    it("rejects legacy mock authentication", async () => {
      const response = await request(app)
        .get(`/api/users/${alex._id}/connections`)
        .set("Mock-User-Id", alex._id);

      expect(response.status).to.equal(401);
    });
  });

  describe("Concurrent relationship operations", () => {
    it("prevents simultaneous duplicate requests", async () => {
      const responses = await Promise.all([
        sendRequest(alexSession, jordan._id),
        sendRequest(alexSession, jordan._id),
      ]);

      expect(
        responses.map(response => response.status).sort()
      ).to.deep.equal([201, 409]);

      expect(await countActiveRelationships())
        .to.equal(1);
    });

    it("prevents simultaneous reverse-direction requests", async () => {
      const responses = await Promise.all([
        sendRequest(alexSession, jordan._id),
        sendRequest(jordanSession, alex._id),
      ]);

      expect(
        responses.map(response => response.status).sort()
      ).to.deep.equal([201, 409]);

      expect(await countActiveRelationships())
        .to.equal(1);
    });

    it("enforces the unique active relationship index", async () => {
      await createPendingRequest();

      let databaseError;

      try {
        await ConnectionRequest.create({
          senderId: jordan._id,
          recipientId: alex._id,
          status: "pending",
        });
      } catch (error) {
        databaseError = error;
      }

      expect(databaseError).to.exist;
      expect(databaseError.code).to.equal(11000);

      expect(await countActiveRelationships())
        .to.equal(1);
    });

    it("allows only one concurrent accept or decline transition", async () => {
      const requestId = await createPendingRequest();

      const responses = await Promise.all([
        updateRequest(
          jordanSession,
          requestId,
          "accepted"
        ),
        updateRequest(
          jordanSession,
          requestId,
          "declined"
        ),
      ]);

      expect(
        responses.map(response => response.status).sort()
      ).to.deep.equal([200, 409]);

      const successful = responses.find(
        response => response.status === 200
      );

      const rejected = responses.find(
        response => response.status === 409
      );

      expect(rejected.body.error.code)
        .to.equal("INVALID_TRANSITION");

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal(
        successful.body.status
      );
    });

    it("allows only one concurrent disconnection", async () => {
      const requestId = await createAcceptedConnection();

      const responses = await Promise.all([
        disconnect(
          alexSession,
          alex._id,
          jordan._id
        ),
        disconnect(
          jordanSession,
          jordan._id,
          alex._id
        ),
      ]);

      expect(
        responses.map(response => response.status).sort()
      ).to.deep.equal([204, 404]);

      const stored = await ConnectionRequest.findById(
        requestId
      );

      expect(stored.status).to.equal("disconnected");

      expect(await countActiveRelationships())
        .to.equal(0);
    });
  });

it("[Maurice] allows only one concurrent acceptance or cancellation", async () => {
  const requestId = await createPendingRequest();

  const responses = await Promise.all([
    updateRequest(jordanSession, requestId, "accepted"),
    updateRequest(alexSession, requestId, "cancelled")
  ]);

  // Only one action should succeed.
  expect(
    responses.map((response) => response.status).sort()
  ).to.deep.equal([200, 409]);

  const successful = responses.find(
    (response) => response.status === 200
  );

  const rejected = responses.find(
    (response) => response.status === 409
  );

  expect(rejected.body.error.code)
    .to.equal("INVALID_TRANSITION");

  // Verify the actual stored database record.
  const stored = await ConnectionRequest.findById(requestId);

  expect(stored.status).to.equal(successful.body.status);

  expect(["accepted", "cancelled"]).to.include(stored.status);

  // Acceptance keeps one active relationship.
  // Cancellation leaves no active relationship.
  expect(await countActiveRelationships()).to.equal(
    stored.status === "accepted" ? 1 : 0
  );
});

});
