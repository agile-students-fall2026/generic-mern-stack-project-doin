import { expect } from "chai";
import { app, request } from "./helpers/http.js";

import {mockParticipationDatabase,
} from "./helpers/participationDb.js";

describe("[Maurice] MongoDB My Events API", () => {
  const alex = "user-alex";
  const jordan = "user-jordan";
  const sam = "user-sam";

  let database;

  beforeEach(() => {
    database = mockParticipationDatabase(app);
  });

  afterEach(() => {
    database.restore();
  });

  function getEvents(
    userId,
    type,
    actorId = userId
  ) {
    const endpoint = `/api/users/${userId}/events`;

    const url = type === undefined
      ? endpoint
      : `${endpoint}?type=${encodeURIComponent(type)}`;

    return request(app)
      .get(url)
      .set("Cookie", database.cookieFor(actorId));
  }

  function getEvent() {
    return database.events.get("event-test");
  }

  describe("Event filters", () => {
    it("returns events a user has joined", async () => {
      getEvent().attendeeIds = [jordan];

      const response = await getEvents(
        jordan,
        "joined"
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);
      expect(response.body[0].id)
        .to.equal("event-test");
    });

    it("returns events a user is hosting", async () => {
      const response = await getEvents(
        alex,
        "hosting"
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);
      expect(response.body[0].organizerId)
        .to.equal(alex);
    });

    it("returns joined and hosted events without a filter", async () => {
      getEvent().attendeeIds = [jordan];

      database.createEvent({
        _id: "event-hosted",
        title: "Jordan's Event",
        organizerId: jordan,
      });

      const response = await getEvents(jordan);

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(2);

      expect(response.body.map(event => event.id))
        .to.have.members([
          "event-test",
          "event-hosted",
        ]);
    });

    it("returns an empty array without matching events", async () => {
      const response = await getEvents(
        sam,
        "joined"
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("does not include hosted events in joined results even with legacy organizer attendance", async () => {
      getEvent().attendeeIds = [alex, jordan];

      const joined = await getEvents(alex, "joined");

      expect(joined.status).to.equal(200);
      expect(joined.body).to.deep.equal([]);

      const hosting = await getEvents(alex, "hosting");

      expect(hosting.status).to.equal(200);

      expect(hosting.body).to.have.lengthOf(1);

      expect(hosting.body[0].id)
        .to.equal("event-test");

      expect(hosting.body[0].organizerId)
        .to.equal(alex);

      expect(hosting.body[0].attendeeIds)
        .to.deep.equal([jordan]);
    });

    it("does not include joined events in hosting results", async () => {
      getEvent().attendeeIds = [jordan];

      const response = await getEvents(
        jordan,
        "hosting"
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("does not return unrelated events", async () => {
      getEvent().attendeeIds = [jordan];

      const response = await getEvents(sam);

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("treats an empty filter as unfiltered", async () => {
      const response = await getEvents(alex, "");

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);
    });

    it("excludes cancelled events from joined results", async () => {
      getEvent().attendeeIds = [jordan];
      getEvent().status = "cancelled";

      const response = await getEvents(
        jordan,
        "joined"
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("excludes cancelled events from hosting results", async () => {
      getEvent().status = "cancelled";

      const response = await getEvents(
        alex,
        "hosting"
      );

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });

    it("excludes cancelled events from unfiltered results", async () => {
      getEvent().status = "cancelled";

      const response = await getEvents(alex);

      expect(response.status).to.equal(200);
      expect(response.body).to.deep.equal([]);
    });
  });

  describe("Validation and authorization", () => {
    it("returns 404 for a nonexistent user", async () => {
      const response = await getEvents(
        "user-nonexistent",
        undefined,
        jordan
      );

      expect(response.status).to.equal(404);
      expect(response.body.error.code)
        .to.equal("NOT_FOUND");
    });

    it("prevents users from viewing another user's events", async () => {
      const response = await getEvents(
        alex,
        undefined,
        jordan
      );

      expect(response.status).to.equal(403);
      expect(response.body.error.code)
        .to.equal("FORBIDDEN");
    });

    it("rejects invalid event filters", async () => {
      const response = await getEvents(
        jordan,
        "invalid"
      );

      expect(response.status).to.equal(400);
      expect(response.body.error.code)
        .to.equal("VALIDATION_ERROR");
    });

    it("rejects malformed user identifiers", async () => {
      const response = await getEvents(
        "invalid-user",
        undefined,
        jordan
      );

      expect(response.status).to.equal(400);
      expect(response.body.error.code)
        .to.equal("VALIDATION_ERROR");
    });

    it("rejects repeated filter parameters", async () => {
      const response = await request(app)
        .get(
          `/api/users/${jordan}/events?type=joined&type=hosting`
        )
        .set(
          "Cookie",
          database.cookieFor(jordan)
        );

      expect(response.status).to.equal(400);
    });

    it("requires JWT authentication", async () => {
      const response = await request(app)
        .get(`/api/users/${jordan}/events`);

      expect(response.status).to.equal(401);
      expect(response.body.error.code)
        .to.equal("AUTH_REQUIRED");
    });

    it("rejects legacy mock identity headers", async () => {
      const response = await request(app)
        .get(`/api/users/${jordan}/events`)
        .set("Mock-User-Id", jordan);

      expect(response.status).to.equal(401);
    });

    it("does not expose internal database fields", async () => {
      const response = await getEvents(alex);

      expect(response.status).to.equal(200);
      expect(response.body).to.have.lengthOf(1);
      expect(response.body[0].id)
        .to.equal("event-test");

      expect(response.body[0])
        .to.not.have.property("_id");

      expect(response.body[0])
        .to.not.have.property("__v");
    });
  });
  describe("Participation and event consistency", () => {
  it("updates My Events after joining and leaving", async () => {
    const joined = await request(app)
      .post("/api/events/event-test/rsvp")
      .set(
        "Cookie",
        database.cookieFor(jordan)
      );

    expect(joined.status).to.equal(200);

    const afterJoin = await getEvents(
      jordan,
      "joined"
    );

    expect(afterJoin.status).to.equal(200);

    expect(afterJoin.body.map(event => event.id))
      .to.include("event-test");

    const left = await request(app)
      .delete("/api/events/event-test/rsvp")
      .set(
        "Cookie",
        database.cookieFor(jordan)
      );

    expect(left.status).to.equal(200);

    const afterLeave = await getEvents(
      jordan,
      "joined"
    );

    expect(afterLeave.status).to.equal(200);

    expect(afterLeave.body.map(event => event.id))
      .to.not.include("event-test");
  });

  it("reflects newly created hosted events", async () => {
    const before = await getEvents(
      jordan,
      "hosting"
    );

    expect(before.status).to.equal(200);
    expect(before.body).to.deep.equal([]);

    database.createEvent({
      _id: "event-new",
      title: "New Event",
      organizerId: jordan,
    });

    const after = await getEvents(
      jordan,
      "hosting"
    );

    expect(after.status).to.equal(200);

    expect(after.body.map(event => event.id))
      .to.include("event-new");
  });

  it("reflects edited event information", async () => {
    getEvent().attendeeIds = [jordan];

    const before = await getEvents(
      jordan,
      "joined"
    );

    expect(before.status).to.equal(200);
    expect(before.body[0].title)
      .to.equal("Test Event");

    getEvent().title = "Updated Event";

    const after = await getEvents(
      jordan,
      "joined"
    );

    expect(after.status).to.equal(200);
    expect(after.body[0].title)
      .to.equal("Updated Event");
  });

  it("removes cancelled events from both users' results", async () => {
    getEvent().attendeeIds = [jordan];

    expect((await getEvents(alex)).body)
      .to.have.lengthOf(1);

    expect((await getEvents(jordan)).body)
      .to.have.lengthOf(1);

    getEvent().status = "cancelled";

    expect((await getEvents(alex)).body)
      .to.deep.equal([]);

    expect((await getEvents(jordan)).body)
      .to.deep.equal([]);
  });

  it("preserves hosted events when a guest leaves", async () => {
    getEvent().attendeeIds = [jordan];

    const left = await request(app)
      .delete("/api/events/event-test/rsvp")
      .set(
        "Cookie",
        database.cookieFor(jordan)
      );

    expect(left.status).to.equal(200);

    const hosted = await getEvents(
      alex,
      "hosting"
    );

    expect(hosted.status).to.equal(200);
    expect(hosted.body).to.have.lengthOf(1);
    expect(hosted.body[0].attendeeIds)
      .to.deep.equal([]);
  });
});
});