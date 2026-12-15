import { expect } from "chai";
import request from "supertest";
import Event from "../src/models/Event.js";
import { mockEventAuthentication } from "./helpers/eventAuth.js";
import { createTestApp } from "./helpers/http.js";

describe("[Elize] MongoDB Event Management #179", function () {
    const app = createTestApp();
let auth;

    let currentUser;
    let event;
    let capturedFilter;
    let capturedUpdate;
    let simulateConflict;
    let writeCount;

    const originalFindById = Event.findById;
    const originalFindOneAndUpdate = Event.findOneAndUpdate;
const productionApp = createTestApp();

function api(method, path) {
    const req = request(app)[method](path)
        .set("Origin", "http://127.0.0.1:5173");

    if (currentUser) {
        req.set("Cookie", auth.cookie(currentUser.id));
    }

    return req;
}

   beforeEach(function () {
    auth = mockEventAuthentication(app);
    currentUser = { id: "user-alex" };

        event = new Event({
            _id: "event-tennis",
            title: "Tennis Meetup",
            description: "Play tennis together.",
            date: "2027-01-15",
            startTime: "10:00",
            endTime: "12:00",
            timezone: "America/New_York",
            location: "Brooklyn",
            category: "Sports",
            organizerId: "user-alex",
            attendeeIds: ["user-jordan"],
            capacity: 5,
            status: "active",
        });

        capturedFilter = null;
        capturedUpdate = null;
        simulateConflict = false;
        writeCount = 0;

        Event.findById = async (id) => {
            return event && event._id === id
                ? event
                : null;
        };

        Event.findOneAndUpdate = async (filter, update) => {
            capturedFilter = filter;
            capturedUpdate = update;
            writeCount++;

            if (simulateConflict) return null;

            event.set(update.$set);

            return event;
        };
    });

   afterEach(function () {
    auth.restore();
    Event.findById = originalFindById;
    Event.findOneAndUpdate = originalFindOneAndUpdate;
});

    it("allows the organizer to edit an event", async function () {
        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "Updated Tennis Meetup" });

        expect(response.status).to.equal(200);
        expect(response.body.title).to.equal(
            "Updated Tennis Meetup"
        );
    });

    it("preserves omitted event fields", async function () {
        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(200);
        expect(response.body.location).to.equal("Brooklyn");
        expect(response.body.capacity).to.equal(5);
    });

    it("preserves existing attendees during edits", async function () {
        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(200);
        expect(response.body.attendeeIds).to.deep.equal([
            "user-jordan",
        ]);

        expect(capturedUpdate.$set)
            .not.to.have.property("attendeeIds");
    });

    it("edits legacy events at guest capacity and preserves every guest", async function () {
        const storedAttendees = ["user-jordan", "user-alex", "user-taylor"];
        const guests = ["user-jordan", "user-taylor"];
        event.attendeeIds = storedAttendees;

        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "New Title", capacity: 2 });

        expect(response.status).to.equal(200);
        expect(response.body).to.include({ title: "New Title", capacity: 2, organizerId: "user-alex" });
        expect(response.body.attendeeIds).to.deep.equal(guests);
        expect(capturedFilter.attendeeIds).to.deep.equal(storedAttendees);
        expect(event.attendeeIds).to.deep.equal(guests);
        await event.validate();
    });

    it("rejects legacy capacity changes below the guest count without writing", async function () {
        const storedAttendees = ["user-jordan", "user-alex", "user-taylor"];
        event.attendeeIds = storedAttendees;

        const response = await api("patch", "/api/events/event-tennis")
            .send({ capacity: 1 });

        expect(response.status).to.equal(409);
        expect(response.body.error.code).to.equal("CAPACITY_BELOW_GUEST_COUNT");
        expect(writeCount).to.equal(0);
        expect(event.attendeeIds).to.deep.equal(storedAttendees);
    });

    it("rejects editing by a different user", async function () {
        currentUser = { id: "user-jordan" };

        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "Unauthorized Edit" });

        expect(response.status).to.equal(403);
        expect(writeCount).to.equal(0);
    });

    it("requires authentication for editing", async function () {
        currentUser = undefined;

        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(401);
        expect(writeCount).to.equal(0);
    });

    it("rejects nonexistent events", async function () {
        const response = await api("patch", "/api/events/event-missing")
            .send({ title: "New Title" });

        expect(response.status).to.equal(404);
        expect(writeCount).to.equal(0);
    });

    it("rejects protected attendee modifications", async function () {
        const response = await api("patch", "/api/events/event-tennis")
            .send({ attendeeIds: [] });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
    });

    it("rejects organizer modifications", async function () {
        const response = await api("patch", "/api/events/event-tennis")
            .send({ organizerId: "user-jordan" });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
    });

    it("rejects invalid resulting time ranges", async function () {
        const response = await api("patch", "/api/events/event-tennis")
            .send({ endTime: "09:00" });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
        expect(event.endTime).to.equal("12:00");
    });

    it("allows capacity equal to the guest count", async function () {
        const response = await api("patch", "/api/events/event-tennis")
            .send({ capacity: 1 });

        expect(response.status).to.equal(200);
        expect(response.body.capacity).to.equal(1);
    });

    it("rejects capacity below existing attendance", async function () {
        event.attendeeIds = [
            "user-jordan",
            "user-taylor",
        ];

        const response = await api("patch", "/api/events/event-tennis")
            .send({ capacity: 1 });

        expect(response.status).to.equal(409);
        expect(writeCount).to.equal(0);
        expect(event.capacity).to.equal(5);
    });

    it("allows clearing an event image", async function () {
        const response = await api("patch", "/api/events/event-tennis")
            .send({ imageUrl: "" });

        expect(response.status).to.equal(200);
        expect(response.body.imageUrl).to.equal(
            "/static/images/event-default.svg"
        );
    });

    it("includes attendance and active status in the atomic filter", async function () {
        const response = await api("patch", "/api/events/event-tennis")
            .send({ capacity: 2 });

        expect(response.status).to.equal(200);

        expect(capturedFilter._id).to.equal("event-tennis");
        expect(capturedFilter.organizerId).to.equal("user-alex");
        expect(capturedFilter.status).to.equal("active");
        expect(capturedFilter.capacity).to.equal(5);

        expect(capturedFilter.attendeeIds).to.deep.equal([
            "user-jordan",
        ]);
    });

    it("matches the stored legacy timezone during an unrelated edit", async function () {
        event = Event.hydrate({ ...event.toObject(), timezone: "GMT" });

        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(200);
        expect(response.body.timezone).to.equal("GMT");
        expect(Event.find().cast(Event, capturedFilter).$and[0].$expr).to.deep.equal({
            $eq: [{ $ifNull: ["$timezone", "America/New_York"] }, { $literal: "GMT" }],
        });
    });

    it("rejects a simulated concurrent modification", async function () {
        simulateConflict = true;

        const response = await api("patch", "/api/events/event-tennis")
            .send({ capacity: 2 });

        expect(response.status).to.equal(409);
        expect(event.capacity).to.equal(5);
    });

    it("allows the organizer to cancel an event", async function () {
        const response = await api("delete", "/api/events/event-tennis");

        expect(response.status).to.equal(200);
        expect(response.body.status).to.equal("cancelled");

        expect(capturedUpdate).to.deep.equal({
            $set: { status: "cancelled" },
        });
    });

    it("preserves attendees during cancellation", async function () {
        const response = await api("delete", "/api/events/event-tennis");

        expect(response.status).to.equal(200);
        expect(response.body.attendeeIds).to.deep.equal([
            "user-jordan",
        ]);
    });

    it("rejects cancellation by another user", async function () {
        currentUser = { id: "user-jordan" };

        const response = await api("delete", "/api/events/event-tennis");

        expect(response.status).to.equal(403);
        expect(writeCount).to.equal(0);
    });

    it("rejects editing a cancelled event", async function () {
        event.status = "cancelled";

        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(409);
        expect(writeCount).to.equal(0);
    });

    it("rejects repeated cancellation", async function () {
        event.status = "cancelled";

        const response = await api("delete", "/api/events/event-tennis");

        expect(response.status).to.equal(409);
        expect(writeCount).to.equal(0);
    });

    it("rejects a simulated concurrent cancellation", async function () {
        simulateConflict = true;

        const response = await api("delete", "/api/events/event-tennis");

        expect(response.status).to.equal(409);
    });

it("rejects legacy identity headers on PATCH", async function () {
    const response = await request(productionApp)
        .patch("/api/events/event-tennis")
        .set("Origin", "http://127.0.0.1:5173")
        .set("Mock-User-Id", "user-alex")
        .send({ title: "New Title" });

    expect(response.status).to.equal(401);
});

it("rejects legacy identity headers on DELETE", async function () {
    const response = await request(productionApp)
        .delete("/api/events/event-tennis")
        .set("Origin", "http://127.0.0.1:5173")
        .set("Mock-User-Id", "user-alex");

    expect(response.status).to.equal(401);
});

    it("rejects malformed event identifiers", async function () {
        const response = await api("patch", "/api/events/invalid!")
            .send({ title: "New Title" });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
    });

    it("requires authentication for cancellation", async function () {
        currentUser = undefined;

        const response = await api("delete", "/api/events/event-tennis");

        expect(response.status).to.equal(401);
        expect(writeCount).to.equal(0);
    });

    it("rejects cancellation of nonexistent events", async function () {
        const response = await api("delete", "/api/events/event-missing");

        expect(response.status).to.equal(404);
        expect(writeCount).to.equal(0);
    });

    it("handles database lookup errors during editing", async function () {
        Event.findById = async () => {
            throw new Error("Database unavailable");
        };

        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(500);
        expect(writeCount).to.equal(0);
    });

    it("handles database errors during cancellation", async function () {
        Event.findOneAndUpdate = async () => {
            throw new Error("Database unavailable");
        };

        const response = await api("delete", "/api/events/event-tennis");

        expect(response.status).to.equal(500);
        expect(event.status).to.equal("active");
    });

    it("rejects an invalid resulting Mongoose document", async function () {
        event.attendeeIds = ["user-alex", "user-jordan", "user-jordan"];

        const response = await api("patch", "/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
    });

});
