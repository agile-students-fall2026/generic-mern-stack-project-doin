import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import { expect } from "chai";
import request from "supertest";
import Event from "../../src/models/Event.js";
import Session from "../../src/models/Session.js";
import User from "../../src/models/User.js";
import { authenticateRequest, createTestSession } from "../helpers/auth.js";
import { assertTestConnection, connectTestDatabase, disconnectTestDatabase } from "../helpers/database.js";
import { createAuthenticatedTestUser } from "../helpers/fixtures.js";
import { createIntegrationApp } from "../helpers/integrationApp.js";

describe("[Alpartun] Phase A integration regressions #189", function () {
  this.timeout(30000);

  let app;
  let userIds;
  let eventIds;

  before(async () => {
    await connectTestDatabase();
    app = createIntegrationApp();
  });

  beforeEach(() => {
    userIds = [];
    eventIds = [];
  });

  afterEach(async () => {
    assertTestConnection(User.db);
    await Promise.all([
      Session.deleteMany({ userId: { $in: userIds } }),
      User.deleteMany({ _id: { $in: userIds } }),
      Event.deleteMany({ _id: { $in: eventIds } }),
    ]);
  });

  after(disconnectTestDatabase);

  async function createMember() {
    const user = await createAuthenticatedTestUser({ bio: "Original bio" });
    userIds.push(user.id);
    const session = await createTestSession(Session, user.id);
    return { id: user.id, session };
  }

  async function insertLegacyEvent(organizerId, guestIds, capacity) {
    const event = new Event({
      title: "Printmaking workshop",
      description: "Learn printmaking.",
      date: "2030-06-10",
      startTime: "13:00",
      endTime: "14:00",
      category: "Art",
      location: "Queens",
      organizerId,
      attendeeIds: [organizerId, ...guestIds],
      capacity,
    });
    eventIds.push(event.id);
    await Event.collection.insertOne(event.toObject());
    return event.id;
  }

  function api(method, path, member) {
    return authenticateRequest(request(app)[method](path), member.session);
  }

  it("edits a legacy event at guest capacity and persists all guests", async () => {
    const host = await createMember();
    const firstGuest = await createMember();
    const secondGuest = await createMember();
    const guests = [firstGuest.id, secondGuest.id];
    const eventId = await insertLegacyEvent(host.id, guests, 3);
    const path = `/api/events/${eventId}`;
    const before = await Event.findById(eventId).lean();

    const denied = await api("patch", path, host).send({ capacity: 1 }).expect(409);
    expect(denied.body.error.code).to.equal("CAPACITY_BELOW_GUEST_COUNT");
    expect(await Event.findById(eventId).lean()).to.deep.equal(before);

    const changes = { title: "Updated workshop", capacity: 2 };
    await api("patch", path, host).send(changes).expect(200);
    const saved = await Event.findById(eventId);
    expect(saved.toObject()).to.deep.equal({ ...before, ...changes, attendeeIds: guests });
    await saved.validate();
  });

  it("keeps a concurrent RSVP when a legacy edit's attendance snapshot is stale", async () => {
    const host = await createMember();
    const firstGuest = await createMember();
    const secondGuest = await createMember();
    const eventId = await insertLegacyEvent(host.id, [firstGuest.id], 2);
    const path = `/api/events/${eventId}`;
    const findOneAndUpdate = Event.findOneAndUpdate.bind(Event);
    const edit = mock.method(Event, "findOneAndUpdate", async (filter, update, options) => {
      if (update.$set?.capacity === 1) {
        await api("post", `${path}/rsvp`, secondGuest).expect(200);
      }
      return findOneAndUpdate(filter, update, options);
    });

    try {
      const response = await api("patch", path, host).send({ capacity: 1 }).expect(409);
      expect(response.body.error.code).to.equal("EVENT_CONFLICT");
    } finally {
      edit.mock.restore();
    }

    const saved = await Event.findById(eventId).lean();
    expect(saved.capacity).to.equal(2);
    expect(saved.attendeeIds).to.deep.equal([host.id, firstGuest.id, secondGuest.id]);
  });

  it("keeps the losing profile intact when concurrent edits claim the same username", async () => {
    const first = await createMember();
    const second = await createMember();
    const readProfile = (id) => User.findById(id).select("+email +credentials").lean();
    const before = await Promise.all([readProfile(first.id), readProfile(second.id)]);
    const username = `phase-a-${randomUUID()}`;
    const requests = [username, username.toUpperCase()].map((value) => ({ username: value, bio: "New bio" }));
    const bothWriting = Promise.withResolvers();
    const updateOne = User.collection.updateOne.bind(User.collection);
    let writeCount = 0;
    const writes = mock.method(User.collection, "updateOne", async (...args) => {
      writeCount += 1;
      if (writeCount === 2) bothWriting.resolve();
      await bothWriting.promise;
      return updateOne(...args);
    });

    const timeout = setTimeout(() => bothWriting.reject(new Error("Both profile edits must reach the index")), 10000);
    let responses;
    try {
      responses = await Promise.all([
        api("patch", `/api/users/${first.id}`, first).send(requests[0]),
        api("patch", `/api/users/${second.id}`, second).send(requests[1]),
        bothWriting.promise,
      ]);
    } finally {
      clearTimeout(timeout);
      writes.mock.restore();
    }

    const [firstEdit, secondEdit] = responses;
    expect([firstEdit.status, secondEdit.status]).to.have.members([200, 409]);
    const winner = firstEdit.status === 200 ? 0 : 1;
    const loser = 1 - winner;
    expect(responses[loser].body.error.code).to.equal("DUPLICATE_USERNAME");
    expect(await readProfile(before[winner]._id)).to.deep.equal({ ...before[winner], ...requests[winner] });
    expect(await readProfile(before[loser]._id)).to.deep.equal(before[loser]);
  });
});
