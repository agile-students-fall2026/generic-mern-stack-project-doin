import { expect } from "chai";
import request from "supertest";
import Event from "../../src/models/Event.js";
import Session from "../../src/models/Session.js";
import { authenticateRequest, createTestSession } from "../helpers/auth.js";
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from "../helpers/database.js";
import { createAuthenticatedTestUser } from "../helpers/fixtures.js";
import { createIntegrationApp } from "../helpers/integrationApp.js";

describe("Event completion", function () {
  let app;

  before(async function () {
    await connectTestDatabase();
    app = createIntegrationApp();
  });
  after(disconnectTestDatabase);
  beforeEach(clearTestDatabase);

  it("uses the stored zone for listing, search, filtering, and write guards, while keeping history", async function () {
    const [host, guest, visitor] = await Promise.all(Array.from({ length: 3 }, () => createAuthenticatedTestUser()));
    const [hostSession, guestSession, visitorSession] = await Promise.all(
      [host, guest, visitor].map((user) => createTestSession(Session, user.id)),
    );
    const utc = new Date().toISOString();
    const fields = {
      title: "Completion boundary",
      description: "Same wall-clock schedule in two zones.",
      location: "Brooklyn",
      category: "Art",
      organizerId: host.id,
      attendeeIds: [guest.id],
      capacity: 5,
      // This wall time ends on the previous UTC date in one zone and the next date in the other.
      date: utc.slice(0, 10),
      startTime: "11:00",
      endTime: "12:15",
    };
    const [ended, stillOpen] = await Event.create([
      { ...fields, timezone: "Pacific/Kiritimati" },
      { ...fields, timezone: "Etc/GMT+12" },
    ]);
    const api = (session, method, path) => authenticateRequest(request(app)[method](path), session);

    for (const filters of [{}, { search: "Completion" }, { category: "Art", location: "Brooklyn", date: fields.date }]) {
      const response = await api(visitorSession, "get", "/api/events").query(filters).expect(200);
      expect(response.body.map((event) => event.id)).to.deep.equal([stillOpen.id]);
    }

    const route = "/api/events/" + ended.id;
    const original = (await api(guestSession, "get", route).expect(200)).body;
    for (const write of [
      api(visitorSession, "post", route + "/rsvp"),
      api(guestSession, "delete", route + "/rsvp"),
      api(hostSession, "patch", route).send({ title: "Late edit" }),
      api(hostSession, "delete", route),
    ]) {
      const response = await write.expect(409);
      expect(response.body.error.code).to.equal("EVENT_ENDED");
    }
    expect((await api(guestSession, "get", route).expect(200)).body).to.deep.equal(original);

    for (const [session, user, type] of [[guestSession, guest, "joined"], [hostSession, host, "hosting"]]) {
      const response = await api(session, "get", `/api/users/${user.id}/events`).query({ type }).expect(200);
      expect(response.body.find((event) => event.id === ended.id)).to.deep.equal(original);
    }
    await api(visitorSession, "post", `/api/events/${stillOpen.id}/rsvp`).expect(200);
  });
});
