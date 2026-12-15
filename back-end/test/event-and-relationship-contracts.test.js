import { mock } from "node:test";
import { expect } from "chai";
import Event from "../src/models/Event.js";
import { getFutureEventFixtures } from "./helpers/fixtures.js";
import { app, request } from "./helpers/http.js";
import { mockConnectionsDatabase } from "./helpers/connectionsDb.js";

const host = "user-alex";
const firstGuest = "user-jordan";
const outsider = "user-sam";

describe("[Alpartun] Event scheduling, guest capacity, images, and relationship contracts", () => {
  let db;
  let events;
  let eventMocks;

  beforeEach(() => {
    db = mockConnectionsDatabase(app);
    events = new Map();
    eventMocks = [
      mock.method(Event, "find", async ({ status }) =>
        [...events.values()].filter((event) => event.status === status)),
      mock.method(Event, "findById", async (id) => events.get(id) ?? null),
      mock.method(Event, "findOneAndUpdate", async (filter, { $set }) => {
        const event = events.get(filter._id);
        if (!event || event.organizerId !== filter.organizerId || event.status !== filter.status) return null;
        return event.set($set);
      }),
    ];
  });

  afterEach(() => {
    for (const method of eventMocks) method.mock.restore();
    db.restore();
  });

  const api = (method, path, user = host) => request(app)[method](path).set("Cookie", db.cookieFor(user));
  const getProfile = (id) => api("get", `/api/users/${id}`, outsider).expect(200);

  it("publishes versioned worldwide timezone options and country and alias mappings", async () => {
    const { body } = await request(app).get("/api/events/timezones").expect(200);
    expect(Object.keys(body.zones)).to.have.length.above(400);
    expect(body.zones["Europe/Paris"]).to.include("FR");
    expect(body.zones["Europe/Istanbul"]).to.include("TR");
    expect(body.aliases.Turkey).to.equal("Europe/Istanbul");
    expect(body.aliases["Asia/Calcutta"]).to.equal("Asia/Kolkata");
  });

  it("reports public aggregate stats without exposing other users' relationship lists", async () => {
    const fixture = getFutureEventFixtures()[0];
    const event = Event.hydrate({ ...fixture, attendeeIds: [host, firstGuest] });
    events.set(event.id, event);

    const hostProfile = await getProfile(host);
    expect(hostProfile.body.stats).to.include({ hosted: 1, attended: 0 });
    const guest = await getProfile(firstGuest);
    expect(guest.body.stats).to.include({ attended: 1 });
    expect(guest.body).not.to.have.any.keys("connectionRequests", "connectedUsers", "email", "credentials");
    await api("get", `/api/users/${firstGuest}/connections`).expect(403);
    await api("get", `/api/users/${firstGuest}/connection-requests`).expect(403);
    await api("delete", `/api/events/${event.id}`, host).expect(200);
    expect((await getProfile(firstGuest)).body.stats.attended).to.equal(0);
    expect((await getProfile(host)).body.stats.hosted).to.equal(0);
  });

  for (const disconnecting of [host, firstGuest]) {
    it(`allows ${disconnecting} to disconnect, updates both counts, and permits a new request`, async () => {
      const sent = await api("post", "/api/connections/requests").send({ recipientId: firstGuest }).expect(201);
      await api("patch", `/api/connections/requests/${sent.body.id}`, firstGuest).send({ status: "accepted" }).expect(200);
      for (const id of [host, firstGuest]) {
        expect((await getProfile(id)).body.stats.connections).to.equal(1);
      }

      const other = disconnecting === host ? firstGuest : host;
      const path = `/api/users/${disconnecting}/connections/${other}`;
      await request(app).delete(path).expect(401);
      await api("delete", path, outsider).expect(403);
      await api("delete", path, disconnecting).expect(204);
      await api("delete", path, disconnecting).expect(404);
      for (const id of [host, firstGuest]) {
        expect((await api("get", `/api/users/${id}/connections`, id).expect(200)).body).to.deep.equal([]);
        expect((await getProfile(id)).body.stats.connections).to.equal(0);
      }

      const reconnect = await api("post", "/api/connections/requests", other)
        .send({ recipientId: disconnecting }).expect(201);
      await api("patch", `/api/connections/requests/${reconnect.body.id}`, disconnecting)
        .send({ status: "accepted" }).expect(200);
      for (const id of [host, firstGuest]) {
        expect((await getProfile(id)).body.stats.connections).to.equal(1);
      }
    });
  }
});
