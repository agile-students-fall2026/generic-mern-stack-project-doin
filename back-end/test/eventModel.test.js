import { expect } from "chai";
import mongoose from "mongoose";
import Event from "../src/models/Event.js";
import { serializeEvent } from "../src/shared/serializers.js";

describe("Event Model", function () {
    function createEvent(changes = {}) {
        return new Event({
            title: "Tennis Meetup",
            description: "Play tennis with new friends.",
            date: "2026-12-10",
            startTime: "15:00",
            endTime: "17:00",
            location: "Central Park",
            category: "Sports",
            organizerId: new mongoose.Types.ObjectId(),
            ...changes,
        });
    }

    it("accepts a valid event", async function () {
        const event = createEvent();
        await event.validate();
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
        const userId = new mongoose.Types.ObjectId();

        const event = createEvent({
            attendeeIds: [userId, userId],
        });

        const error = await event.validate().catch((err) => err);

        expect(error.errors).to.have.property("attendeeIds");
    });

    it("rejects capacity below existing attendance", async function () {
        const event = createEvent({
            capacity: 1,
            attendeeIds: [
                new mongoose.Types.ObjectId(),
                new mongoose.Types.ObjectId(),
            ],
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

    it("serializes event IDs as strings", function () {
        const attendeeId = new mongoose.Types.ObjectId();

        const event = createEvent({
            attendeeIds: [attendeeId],
        });

        const result = serializeEvent(event);

        expect(result.id).to.equal(String(event._id));
        expect(result.organizerId).to.equal(
            String(event.organizerId)
        );
        expect(result.attendeeIds).to.deep.equal([
            String(attendeeId),
        ]);

        expect(result).not.to.have.property("_id");
        expect(result).not.to.have.property("__v");
    });
});