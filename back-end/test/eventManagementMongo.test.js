
import { expect } from "chai";
import express from "express";
import request from "supertest";
import Event from "../src/models/Event.js";

import eventManagementRouter, {
    cancelEvent,
    updateEvent,
} from "../src/routes/eventManagement.js";

describe("[Elize] MongoDB Event Management #179", function () {
    const app = express();
    app.use(express.json());

    let currentUser;
    let event;
    let capturedFilter;
    let capturedUpdate;
    let simulateConflict;
    let writeCount;

    const originalFindById = Event.findById;
    const originalFindOneAndUpdate = Event.findOneAndUpdate;

    // Simulated verified identity for isolated tests only.
    app.use((req, _res, next) => {
        req.currentUser = currentUser;
        next();
    });

    app.patch("/api/events/:eventId", updateEvent);
    app.delete("/api/events/:eventId", cancelEvent);

    app.use((error, _req, res, _next) => {
        res.status(500).json({
            error: error.message,
        });
    });

    const productionApp = express();
    productionApp.use(express.json());
    productionApp.use("/api", eventManagementRouter);

    beforeEach(function () {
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
        Event.findById = originalFindById;
        Event.findOneAndUpdate = originalFindOneAndUpdate;
    });

    it("allows the organizer to edit an event", async function () {
        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ title: "Updated Tennis Meetup" });

        expect(response.status).to.equal(200);
        expect(response.body.title).to.equal(
            "Updated Tennis Meetup"
        );
    });

    it("preserves omitted event fields", async function () {
        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(200);
        expect(response.body.location).to.equal("Brooklyn");
        expect(response.body.capacity).to.equal(5);
    });

    it("preserves existing attendees during edits", async function () {
        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(200);
        expect(response.body.attendeeIds).to.deep.equal([
            "user-jordan",
        ]);

        expect(capturedUpdate.$set)
            .not.to.have.property("attendeeIds");
    });

    it("rejects editing by a different user", async function () {
        currentUser = { id: "user-jordan" };

        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ title: "Unauthorized Edit" });

        expect(response.status).to.equal(403);
        expect(writeCount).to.equal(0);
    });

    it("requires authentication for editing", async function () {
        currentUser = undefined;

        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(401);
        expect(writeCount).to.equal(0);
    });

    it("rejects nonexistent events", async function () {
        const response = await request(app)
            .patch("/api/events/event-missing")
            .send({ title: "New Title" });

        expect(response.status).to.equal(404);
        expect(writeCount).to.equal(0);
    });

    it("rejects protected attendee modifications", async function () {
        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ attendeeIds: [] });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
    });

    it("rejects organizer modifications", async function () {
        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ organizerId: "user-jordan" });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
    });

    it("rejects invalid resulting time ranges", async function () {
        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ endTime: "09:00" });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
        expect(event.endTime).to.equal("12:00");
    });

    it("allows capacity equal to the guest count", async function () {
        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ capacity: 1 });

        expect(response.status).to.equal(200);
        expect(response.body.capacity).to.equal(1);
    });

    it("rejects capacity below existing attendance", async function () {
        event.attendeeIds = [
            "user-jordan",
            "user-taylor",
        ];

        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ capacity: 1 });

        expect(response.status).to.equal(409);
        expect(writeCount).to.equal(0);
        expect(event.capacity).to.equal(5);
    });

    it("allows clearing an event image", async function () {
        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ imageUrl: "" });

        expect(response.status).to.equal(200);
        expect(response.body.imageUrl).to.equal(
            "/static/images/event-default.svg"
        );
    });

    it("includes attendance and active status in the atomic filter", async function () {
        const response = await request(app)
            .patch("/api/events/event-tennis")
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

    it("rejects a simulated concurrent modification", async function () {
        simulateConflict = true;

        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ capacity: 2 });

        expect(response.status).to.equal(409);
        expect(event.capacity).to.equal(5);
    });

    it("allows the organizer to cancel an event", async function () {
        const response = await request(app)
            .delete("/api/events/event-tennis");

        expect(response.status).to.equal(200);
        expect(response.body.status).to.equal("cancelled");

        expect(capturedUpdate).to.deep.equal({
            $set: { status: "cancelled" },
        });
    });

    it("preserves attendees during cancellation", async function () {
        const response = await request(app)
            .delete("/api/events/event-tennis");

        expect(response.status).to.equal(200);
        expect(response.body.attendeeIds).to.deep.equal([
            "user-jordan",
        ]);
    });

    it("rejects cancellation by another user", async function () {
        currentUser = { id: "user-jordan" };

        const response = await request(app)
            .delete("/api/events/event-tennis");

        expect(response.status).to.equal(403);
        expect(writeCount).to.equal(0);
    });

    it("rejects editing a cancelled event", async function () {
        event.status = "cancelled";

        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(409);
        expect(writeCount).to.equal(0);
    });

    it("rejects repeated cancellation", async function () {
        event.status = "cancelled";

        const response = await request(app)
            .delete("/api/events/event-tennis");

        expect(response.status).to.equal(409);
        expect(writeCount).to.equal(0);
    });

    it("rejects a simulated concurrent cancellation", async function () {
        simulateConflict = true;

        const response = await request(app)
            .delete("/api/events/event-tennis");

        expect(response.status).to.equal(409);
    });

    it("protects the production PATCH route", async function () {
        const response = await request(productionApp)
            .patch("/api/events/event-tennis")
            .set("x-user-id", "user-alex")
            .send({ title: "New Title" });

        expect(response.status).to.equal(401);
    });

    it("protects the production DELETE route", async function () {
        const response = await request(productionApp)
            .delete("/api/events/event-tennis")
            .set("x-user-id", "user-alex");

        expect(response.status).to.equal(401);
    });

    it("rejects malformed event identifiers", async function () {
        const response = await request(app)
            .patch("/api/events/invalid!")
            .send({ title: "New Title" });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
    });

    it("requires authentication for cancellation", async function () {
        currentUser = undefined;

        const response = await request(app)
            .delete("/api/events/event-tennis");

        expect(response.status).to.equal(401);
        expect(writeCount).to.equal(0);
    });

    it("rejects cancellation of nonexistent events", async function () {
        const response = await request(app)
            .delete("/api/events/event-missing");

        expect(response.status).to.equal(404);
        expect(writeCount).to.equal(0);
    });

    it("handles database lookup errors during editing", async function () {
        Event.findById = async () => {
            throw new Error("Database unavailable");
        };

        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(500);
        expect(writeCount).to.equal(0);
    });

    it("handles database errors during cancellation", async function () {
        Event.findOneAndUpdate = async () => {
            throw new Error("Database unavailable");
        };

        const response = await request(app)
            .delete("/api/events/event-tennis");

        expect(response.status).to.equal(500);
        expect(event.status).to.equal("active");
    });

    it("rejects an invalid resulting Mongoose document", async function () {
        event.organizerId = "user-alex";
        event.attendeeIds = ["user-alex"];

        const response = await request(app)
            .patch("/api/events/event-tennis")
            .send({ title: "New Title" });

        expect(response.status).to.equal(400);
        expect(writeCount).to.equal(0);
    });

});
