import { expect } from "chai";
import Event from "../src/models/Event.js";
import { serializeEvent } from "../src/shared/serializers.js";

describe("[Elize] Event Model", function () {
    function createEvent(changes = {}) {
        return new Event({
            title: "Tennis Meetup",
            description: "Play tennis with new friends.",
            date: "2026-12-10",
            startTime: "15:00",
            endTime: "17:00",
            location: "Central Park",
            category: "Sports",
            organizerId: "user-alex",
            ...changes,
        });
    }

    it("accepts a valid event", async function () {
        const event = createEvent();
        await event.validate();
    });

it("generates a string event ID", function () {
    const event = createEvent();

    expect(event._id).to.be.a("string");

    expect(event._id).to.match(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
});

    it("generates unique event IDs", function () {
        const first = createEvent();
        const second = createEvent();

        expect(first._id).not.to.equal(second._id);
    });

    it("preserves an existing string event ID", async function () {
        const event = createEvent({
            _id: "event-tennis",
        });

        await event.validate();

        expect(event._id).to.equal("event-tennis");
    });

    it("preserves string organizer and attendee IDs", async function () {
        const event = createEvent({
            organizerId: "user-alex",
            attendeeIds: ["user-jordan", "user-sam"],
        });

        await event.validate();

        expect(event.organizerId).to.equal("user-alex");

        expect(event.attendeeIds).to.deep.equal([
            "user-jordan",
            "user-sam",
        ]);
    });

    it("sets the correct default values", function () {
        const event = createEvent();

        expect(event.status).to.equal("active");
        expect(event.capacity).to.equal(20);
        expect(event.attendeeIds).to.deep.equal([]);
        expect(event.timezone).to.equal("America/New_York");

        expect(event.imageUrl).to.equal(
            "/static/images/event-default.svg"
        );
    });

    it("rejects a missing title", async function () {
        const event = createEvent({ title: "" });
        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("title");
    });

    it("rejects an invalid date", async function () {
        const event = createEvent({ date: "2026-02-30" });
        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("date");
    });

    it("rejects an end time before the start time", async function () {
        const event = createEvent({ endTime: "14:00" });
        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("endTime");
    });

    it("rejects an invalid category", async function () {
        const event = createEvent({ category: "Invalid" });
        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("category");
    });

    it("rejects a non-positive capacity", async function () {
        const event = createEvent({ capacity: 0 });
        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("capacity");
    });

    it("rejects a fractional capacity", async function () {
        const event = createEvent({ capacity: 2.5 });
        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("capacity");
    });

    it("rejects duplicate attendee IDs", async function () {
        const event = createEvent({
            attendeeIds: ["user-jordan", "user-jordan"],
        });

        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("attendeeIds");
    });

    it("rejects capacity below existing attendance", async function () {
        const event = createEvent({
            capacity: 1,
            attendeeIds: ["user-jordan", "user-sam"],
        });

        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("capacity");
    });

    it("accepts cancelled events", async function () {
        const event = createEvent({ status: "cancelled" });
        await event.validate();
    });

    it("rejects an invalid status", async function () {
        const event = createEvent({ status: "deleted" });
        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("status");
    });

    it("serializes string IDs correctly", function () {
        const event = createEvent({
            _id: "event-tennis",
            organizerId: "user-alex",
            attendeeIds: ["user-jordan"],
        });

        const result = serializeEvent(event);

        expect(result.id).to.equal("event-tennis");
        expect(result.organizerId).to.equal("user-alex");

        expect(result.attendeeIds).to.deep.equal([
            "user-jordan",
        ]);

        expect(result).not.to.have.property("_id");
        expect(result).not.to.have.property("__v");
    });

    it("converts _id to id using the schema toJSON transformation", function () {
        const event = createEvent({
            _id: "event-tennis",
        });

        const result = event.toJSON();

        expect(result.id).to.equal("event-tennis");
        expect(result).not.to.have.property("_id");
    });

    it("removes the MongoDB version key from JSON", function () {
        const event = createEvent({
            _id: "event-tennis",
            __v: 0,
        });

        const result = event.toJSON();

        expect(result).not.to.have.property("__v");
    });

});