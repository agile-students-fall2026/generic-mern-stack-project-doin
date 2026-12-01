import { expect } from "chai";
import mongoose from "mongoose";
import Event from "../src/models/Event.js";
import { serializeEvent } from "../src/shared/serializers.js";

describe("[Elize] Event Model Compatibility", function () {
    function createEvent(changes = {}) {
        return new Event({
            title: "Tennis Meetup",
            description: "Play tennis with friends.",
            date: "2026-12-10",
            startTime: "15:00",
            endTime: "17:00",
            timezone: "America/New_York",
            location: "Central Park",
            category: "Sports",
            organizerId: new mongoose.Types.ObjectId(),
            attendeeIds: [],
            capacity: 20,
            ...changes,
        });
    }

    it("normalizes lowercase timezone names", async function () {
        const event = createEvent({
            timezone: "america/new_york",
        });

        await event.validate();

        expect(event.timezone).to.equal("America/New_York");
    });

    it("normalizes timezone aliases", async function () {
        const event = createEvent({
            timezone: "US/Eastern",
        });

        await event.validate();

        expect(event.timezone).to.equal("America/New_York");
    });

    it("uses the default image when the image is cleared", async function () {
        const event = createEvent({
            imageUrl: "",
        });

        await event.validate();

        expect(event.imageUrl).to.equal(
            "/static/images/event-default.svg"
        );
    });

    it("does not count the organizer toward guest capacity", async function () {
        const organizerId = new mongoose.Types.ObjectId();
        const guestId = new mongoose.Types.ObjectId();

        const event = createEvent({
            organizerId,
            attendeeIds: [organizerId, guestId],
            capacity: 1,
        });

        await event.validate();

        expect(event.capacity).to.equal(1);
    });

    it("excludes the organizer from serialized attendee IDs", function () {
        const organizerId = new mongoose.Types.ObjectId();
        const guestId = new mongoose.Types.ObjectId();

        const event = createEvent({
            organizerId,
            attendeeIds: [organizerId, guestId],
        });

        const result = serializeEvent(event);

        expect(result.attendeeIds).to.deep.equal([
            String(guestId),
        ]);

        expect(result.organizerId).to.equal(
            String(organizerId)
        );
    });
});