import { expect } from "chai";
import { app, request } from "./helpers/http.js";

import Event from "../src/models/Event.js";

import {
  mockParticipationDatabase,
} from "./helpers/participationDb.js";

describe("[Maurice] MongoDB RSVP API", () => {
  const alex = "user-alex";
  const jordan = "user-jordan";
  const sam = "user-sam";

  const eventId = "event-test";

  let database;

  beforeEach(() => {
    database = mockParticipationDatabase(app);
  });

  afterEach(() => {
    database.restore();
  });

  function join(userId, id = eventId) {
    return request(app)
      .post(`/api/events/${id}/rsvp`)
      .set("Cookie", database.cookieFor(userId));
  }

  function leave(userId, id = eventId) {
    return request(app)
      .delete(`/api/events/${id}/rsvp`)
      .set("Cookie", database.cookieFor(userId));
  }

  function getEvent() {
    return database.events.get(eventId);
  }

  describe("Join event", () => {
    it("allows a user to join an event", async () => {
      const response = await join(jordan);

      expect(response.status).to.equal(200);

      expect(response.body.attendeeIds)
        .to.include(jordan);

      expect(getEvent().attendeeIds)
        .to.include(jordan);
    });

    it("prevents duplicate registrations", async () => {
      await join(jordan);

      const response = await join(jordan);

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("ALREADY_REGISTERED");

      expect(getEvent().attendeeIds)
        .to.deep.equal([jordan]);
    });

    it("prevents joining cancelled events", async () => {
      getEvent().status = "cancelled";

      const response = await join(jordan);

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("EVENT_UNAVAILABLE");

      expect(getEvent().attendeeIds)
        .to.deep.equal([]);
    });

    it("prevents joining full events", async () => {
      getEvent().capacity = 1;
      getEvent().attendeeIds = [sam];

      const response = await join(jordan);

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("EVENT_FULL");

      expect(getEvent().attendeeIds)
        .to.deep.equal([sam]);
    });

    it("returns 404 for nonexistent events", async () => {
      const response = await join(
        jordan,
        "event-nonexistent"
      );

      expect(response.status).to.equal(404);

      expect(response.body.error.code)
        .to.equal("NOT_FOUND");
    });

    it("requires a session cookie", async () => {
      const response = await request(app)
        .post(`/api/events/${eventId}/rsvp`);

      expect(response.status).to.equal(401);

      expect(response.body.error.code)
        .to.equal("AUTH_REQUIRED");

      expect(getEvent().attendeeIds)
        .to.deep.equal([]);
    });

    it("rejects sessions for nonexistent users", async () => {
      const response = await join(
        "user-nonexistent"
      );

      expect(response.status).to.equal(401);

      expect(response.body.error.code)
        .to.equal("INVALID_TOKEN");

      expect(getEvent().attendeeIds)
        .to.deep.equal([]);
    });
  });

  describe("Leave event", () => {
    it("allows a user to leave an event", async () => {
      getEvent().attendeeIds = [jordan];

      const response = await leave(jordan);

      expect(response.status).to.equal(200);

      expect(response.body.attendeeIds)
        .to.not.include(jordan);

      expect(getEvent().attendeeIds)
        .to.deep.equal([]);
    });

    it("rejects leaving an event without registration", async () => {
      const response = await leave(jordan);

      expect(response.status).to.equal(409);

      expect(response.body.error.code)
        .to.equal("NOT_REGISTERED");
    });

    it("returns 404 for nonexistent events", async () => {
      const response = await leave(
        jordan,
        "event-nonexistent"
      );

      expect(response.status).to.equal(404);

      expect(response.body.error.code)
        .to.equal("NOT_FOUND");
    });

    it("allows leaving cancelled events", async () => {
      getEvent().attendeeIds = [jordan];
      getEvent().status = "cancelled";

      const response = await leave(jordan);

      expect(response.status).to.equal(200);

      expect(getEvent().attendeeIds)
        .to.deep.equal([]);

      expect(getEvent().status)
        .to.equal("cancelled");
    });

    it("requires authentication to leave", async () => {
      getEvent().attendeeIds = [jordan];

      const response = await request(app)
        .delete(`/api/events/${eventId}/rsvp`);

      expect(response.status).to.equal(401);

      expect(getEvent().attendeeIds)
        .to.deep.equal([jordan]);
    });
  });
  describe("Validation and authorization", () => {
  it("prevents hosts from joining their own events", async () => {
    const response = await join(alex);

    expect(response.status).to.equal(403);

    expect(response.body.error.code)
      .to.equal("ORGANIZER_CANNOT_RSVP");

    expect(getEvent().attendeeIds)
      .to.deep.equal([]);
  });

  it("prevents hosts from leaving as guests", async () => {
    const response = await leave(alex);

    expect(response.status).to.equal(403);

    expect(response.body.error.code)
      .to.equal("ORGANIZER_CANNOT_RSVP");
  });

  it("rejects malformed event IDs when joining", async () => {
    const response = await join(
      jordan,
      "invalid-event"
    );

    expect(response.status).to.equal(400);

    expect(response.body.error.code)
      .to.equal("VALIDATION_ERROR");
  });

  it("rejects malformed event IDs when leaving", async () => {
    const response = await leave(
      jordan,
      "invalid-event"
    );

    expect(response.status).to.equal(400);
  });

  it("rejects legacy mock authentication", async () => {
    const response = await request(app)
      .post(`/api/events/${eventId}/rsvp`)
      .set("Mock-User-Id", jordan);

    expect(response.status).to.equal(401);

    expect(response.body.error.code)
      .to.equal("AUTH_REQUIRED");
  });

  it("ignores body-supplied participant identities", async () => {
    const response = await request(app)
      .post(`/api/events/${eventId}/rsvp`)
      .set("Cookie", database.cookieFor(jordan))
      .send({
        userId: sam,
        attendeeIds: [alex, sam],
      });

    expect(response.status).to.equal(200);

    expect(getEvent().attendeeIds)
      .to.deep.equal([jordan]);
  });

  it("does not expose internal database fields", async () => {
    const response = await join(jordan);

    expect(response.status).to.equal(200);

    expect(response.body.id)
      .to.equal(eventId);

    expect(response.body)
      .to.not.have.property("_id");

    expect(response.body)
      .to.not.have.property("__v");
  });
});
describe("Atomic attendance operations", () => {
  it("does not count the host toward capacity", async () => {
    getEvent().capacity = 1;

    const response = await join(jordan);

    expect(response.status).to.equal(200);

    expect(getEvent().attendeeIds)
      .to.deep.equal([jordan]);

    expect(getEvent().attendeeIds)
      .to.not.include(alex);
  });

  it("allows only one user to claim the final spot", async () => {
    getEvent().capacity = 1;

    const responses = await Promise.all([
      join(jordan),
      join(sam),
    ]);

    expect(
      responses.map((res) => res.status).sort()
    ).to.deep.equal([200, 409]);

    const rejected = responses.find(
      (res) => res.status === 409
    );

    expect(rejected.body.error.code)
      .to.equal("EVENT_FULL");

    expect(getEvent().attendeeIds)
      .to.have.lengthOf(1);
  });

  it("prevents concurrent duplicate registrations", async () => {
    const responses = await Promise.all([
      join(jordan),
      join(jordan),
    ]);

    expect(
      responses.map((res) => res.status).sort()
    ).to.deep.equal([200, 409]);

    expect(getEvent().attendeeIds)
      .to.deep.equal([jordan]);
  });

  it("prevents duplicate concurrent leave operations", async () => {
    getEvent().attendeeIds = [jordan];

    const responses = await Promise.all([
      leave(jordan),
      leave(jordan),
    ]);

    expect(
      responses.map((res) => res.status).sort()
    ).to.deep.equal([200, 409]);

    expect(getEvent().attendeeIds)
      .to.deep.equal([]);
  });

  it("preserves other attendees when a user leaves", async () => {
    getEvent().attendeeIds = [jordan, sam];

    const response = await leave(jordan);

    expect(response.status).to.equal(200);

    expect(getEvent().attendeeIds)
      .to.deep.equal([sam]);
  });

  it("allows another user to join after a guest leaves", async () => {
    getEvent().capacity = 1;

    expect((await join(jordan)).status)
      .to.equal(200);

    expect((await join(sam)).status)
      .to.equal(409);

    expect((await leave(jordan)).status)
      .to.equal(200);

    expect((await join(sam)).status)
      .to.equal(200);

    expect(getEvent().attendeeIds)
      .to.deep.equal([sam]);
  });

  it("handles concurrent event state changes", async () => {
    Event.findOneAndUpdate.mock.mockImplementationOnce(
      async () => null
    );

    const response = await join(jordan);

    expect(response.status).to.equal(409);

    expect(response.body.error.code)
      .to.equal("EVENT_CONFLICT");
  });

  it("handles concurrent leave state changes", async () => {
    getEvent().attendeeIds = [jordan];

    Event.findOneAndUpdate.mock.mockImplementationOnce(
      async () => null
    );

    const response = await leave(jordan);

    expect(response.status).to.equal(409);

    expect(response.body.error.code)
      .to.equal("EVENT_CONFLICT");
  });
});
});
