import { mockEventAuthentication } from "./helpers/eventAuth.js";
import { expect } from "chai";
import { app, request } from "./helpers/http.js";
import { resetStore, store } from "../src/data/store.js";
import { mockParticipationDatabase } from "./helpers/participationDb.js";

const host = "user-alex";
const firstGuest = "user-jordan";
const existingEvent = "/api/events/event-1";
let auth;

const api = (method, path, user = host) => {
  const req = request(app)[method](path);

  const requiresJwt =
  (method === "post" && path === "/api/events") ||
  (["patch", "delete"].includes(method) &&
    /^\/api\/events\/[^/]+$/.test(path)) ||
  (["post", "delete"].includes(method) &&
    /^\/api\/events\/[^/]+\/rsvp$/.test(path)) ||
  (method === "get" &&
    /^\/api\/users\/[^/]+\/events(?:\?.*)?$/.test(path));

  return requiresJwt
    ? req.set("Cookie", auth.cookie(user))
    : req.set("Mock-User-Id", user);
};

describe("[Alpartun] Event scheduling, guest capacity, images, and relationship contracts", () => {
  beforeEach(() => {
    resetStore();
    auth = mockEventAuthentication(app);
  });

  afterEach(() => {
    auth.restore();
  });

  it("publishes versioned worldwide timezone options and country and alias mappings", async () => {
    const { body } = await request(app).get("/api/events/timezones").expect(200);
    expect(Object.keys(body.zones)).to.have.length.above(400);
    expect(body.zones["Europe/Paris"]).to.include("FR");
    expect(body.zones["Europe/Istanbul"]).to.include("TR");
    expect(body.aliases.Turkey).to.equal("Europe/Istanbul");
    expect(body.aliases["Asia/Calcutta"]).to.equal("Asia/Kolkata");
  });

  it("blocks host RSVP and leave while legacy host entries never occupy a guest place", async () => {
  const db = mockParticipationDatabase(app);

  try {
    const stored = store.events[0];

    stored.attendeeIds = [stored.organizerId];
    stored.capacity = 1;

    db.createEvent({
      ...stored,
      _id: stored.id,
    });

    for (const method of ["post", "delete"]) {
      const { body } = await request(app)
        [method](existingEvent + "/rsvp")
        .set("Cookie", db.cookieFor(stored.organizerId))
        .expect(403);

      expect(body.error.code).to.equal(
        "ORGANIZER_CANNOT_RSVP"
      );
    }

    expect(
      (await request(app).get(existingEvent)).body.attendeeIds
    ).to.deep.equal([]);

    expect(
      (await request(app).get("/api/events")).body[0].attendeeIds
    ).to.deep.equal([]);

    const joinedEvents = await request(app)
      .get(`/api/users/${stored.organizerId}/events?type=joined`)
      .set("Cookie", db.cookieFor(stored.organizerId))
      .expect(200);

    expect(joinedEvents.body).to.deep.equal([]);

    const joined = await request(app)
      .post(existingEvent + "/rsvp")
      .set("Cookie", db.cookieFor(firstGuest))
      .expect(200);

    expect(joined.body.attendeeIds).to.deep.equal([
      firstGuest,
    ]);
  } finally {
    db.restore();
  }
});


  it("reports public aggregate stats without exposing other users' relationship lists", async () => {
    const event = store.events[0];
    event.attendeeIds = [event.organizerId, firstGuest];
    const hostProfile = await request(app).get(`/api/users/${event.organizerId}`).expect(200);
    expect(hostProfile.body.stats).to.include({ hosted: 1, attended: 0 });
    const guest = await request(app).get(`/api/users/${firstGuest}`).expect(200);
    expect(guest.body.stats).to.include({ attended: 1 });
    expect(guest.body).not.to.have.any.keys("connectionRequests", "connectedUsers", "email");
    await api("get", `/api/users/${firstGuest}/connections`).expect(403);
    await api("delete", existingEvent, event.organizerId).expect(200);
    expect((await request(app).get(`/api/users/${firstGuest}`)).body.stats.attended).to.equal(0);
  });

  for (const disconnecting of [host, firstGuest]) {
    it(`allows ${disconnecting} to disconnect, updates both counts, and permits a new request`, async () => {
      const sent = await api("post", "/api/connections/requests").send({ recipientId: firstGuest }).expect(201);
      await api("patch", `/api/connections/requests/${sent.body.id}`, firstGuest).send({ status: "accepted" }).expect(200);
      const other = disconnecting === host ? firstGuest : host;
      const path = `/api/users/${disconnecting}/connections/${other}`;
      const outsider = store.users.find((user) => ![host, firstGuest].includes(user.id)).id;
      await request(app).delete(path).expect(401);
      await api("delete", path, outsider).expect(403);
      await api("delete", path, disconnecting).expect(204);
      await api("delete", path, disconnecting).expect(404);
      for (const id of [host, firstGuest]) {
        expect((await api("get", `/api/users/${id}/connections`, id)).body).to.deep.equal([]);
        expect((await request(app).get(`/api/users/${id}`)).body.stats.connections).to.equal(0);
      }
      await api("post", "/api/connections/requests", other).send({ recipientId: disconnecting }).expect(201);
    });
  }
});
