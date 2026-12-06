import { expect } from "chai";
import request from "supertest";
import Event from "../src/models/Event.js";
import { mockEventAuthentication } from "./helpers/eventAuth.js";
import { createTestApp } from "./helpers/http.js";
describe("[Elize] MongoDB Event Creation", function () {
    const app = createTestApp();
    const unauthenticatedApp = createTestApp();
    const productionApp = createTestApp();
    let auth;

    const originalCreate = Event.create;

    let capturedData;
    let createCalls;

    function validEvent(changes = {}) {
        return {
            title: "Tennis Meetup",
            description: "Play tennis with friends.",
            date: "2026-12-10",
            startTime: "15:00",
            endTime: "17:00",
            timezone: "America/New_York",
            location: "Central Park",
            category: "Sports",
            capacity: 20,
            ...changes,
        };
    }

    beforeEach(function () {
        auth = mockEventAuthentication(app);
        capturedData = undefined;
        createCalls = 0;

        Event.create = async function (data) {
            createCalls++;
            capturedData = data;

            const event = new Event(data);

            await event.validate();

            return event;
        };
    });

    afterEach(function () {
        auth.restore();
        Event.create = originalCreate;
    });

    it("creates a valid event using the Mongoose model", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent());

        expect(res.status).to.equal(201);
        expect(createCalls).to.equal(1);
        expect(res.body.title).to.equal("Tennis Meetup");
    });

    it("generates a UUID string event ID", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent());

        expect(res.status).to.equal(201);
        expect(res.body.id).to.be.a("string");

        expect(res.body.id).to.match(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        );
    });

    it("assigns the organizer from authenticated identity", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent());

        expect(res.status).to.equal(201);
        expect(capturedData.organizerId)
            .to.equal("user-alex");

        expect(res.body.organizerId)
            .to.equal("user-alex");
    });

    it("starts with active status and no attendees", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent());

        expect(res.status).to.equal(201);
        expect(res.body.status).to.equal("active");
        expect(res.body.attendeeIds).to.deep.equal([]);
    });

    it("ignores client-supplied protected fields", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent({
                id: "event-fake",
                _id: "event-fake",
                organizerId: "user-jordan",
                attendeeIds: ["user-sam"],
                status: "cancelled",
            }));

        expect(res.status).to.equal(201);

        expect(res.body.id).not.to.equal("event-fake");
        expect(res.body.organizerId)
            .to.equal("user-alex");

        expect(res.body.attendeeIds).to.deep.equal([]);
        expect(res.body.status).to.equal("active");
    });

    it("rejects unauthenticated event creation", async function () {
        const res = await request(unauthenticatedApp)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .send(validEvent());

        expect(res.status).to.equal(401);
        expect(res.body.error.code).to.equal("AUTH_REQUIRED");
        expect(createCalls).to.equal(0);
    });

    it("does not trust the legacy Mock-User-Id header", async function () {
        const res = await request(productionApp)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Mock-User-Id", "user-alex")
            .send(validEvent());

        expect(res.status).to.equal(401);
        expect(res.body.error.code).to.equal("AUTH_REQUIRED");
        expect(createCalls).to.equal(0);
    });

    it("rejects missing required fields before database writes", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent({ title: "" }));

        expect(res.status).to.equal(400);
        expect(res.body.error.code)
            .to.equal("VALIDATION_ERROR");

        expect(createCalls).to.equal(0);
    });

    it("rejects invalid event dates", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent({
                date: "2026-02-30",
            }));

        expect(res.status).to.equal(400);
        expect(createCalls).to.equal(0);
    });

    it("rejects invalid event times", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent({
                endTime: "14:00",
            }));

        expect(res.status).to.equal(400);
        expect(createCalls).to.equal(0);
    });

    it("rejects invalid capacity", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent({ capacity: -1 }));

        expect(res.status).to.equal(400);
        expect(createCalls).to.equal(0);
    });

    it("normalizes category aliases", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent({
                category: "Gaming",
            }));

        expect(res.status).to.equal(201);
        expect(res.body.category).to.equal("Games");
    });

    it("normalizes timezone aliases", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent({
                timezone: "US/Eastern",
            }));

        expect(res.status).to.equal(201);
        expect(res.body.timezone)
            .to.equal("America/New_York");
    });

    it("uses the default event image", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent({ imageUrl: "" }));

        expect(res.status).to.equal(201);

        expect(res.body.imageUrl)
            .to.equal("/static/images/event-default.svg");
    });

    it("preserves the shared API response structure", async function () {
        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent());

        expect(res.status).to.equal(201);
        expect(res.body).to.have.property("id");
        expect(res.body).to.have.property("organizerId");
        expect(res.body).to.have.property("attendeeIds");
        expect(res.body).not.to.have.property("_id");
        expect(res.body).not.to.have.property("__v");
    });

    it("forwards database errors to the error handler", async function () {
        Event.create = async function () {
            throw new Error("Database unavailable");
        };

        const res = await request(app)
            .post("/api/events")
            .set("Origin", "http://127.0.0.1:5173")
            .set("Cookie", auth.cookie("user-alex"))
            .send(validEvent());

        expect(res.status).to.equal(500);
        expect(res.body.error.code)
            .to.equal("INTERNAL_SERVER_ERROR");
    });
});