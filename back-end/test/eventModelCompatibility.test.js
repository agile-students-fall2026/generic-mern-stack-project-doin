import { expect } from "chai";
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
            organizerId: "user-alex",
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


    it("rejects the organizer in attendeeIds", async function () {
        const event = createEvent({
            organizerId: "user-alex",
            attendeeIds: ["user-alex", "user-jordan"],
            capacity: 2,
        });

        const error = await event.validate().catch((err) => err);

        expect(error).to.be.instanceOf(Error);
        expect(error.errors).to.have.property("attendeeIds");
    });

    it("accepts guest attendance equal to capacity", async function () {
        const event = createEvent({
            organizerId: "user-alex",
            attendeeIds: ["user-jordan"],
            capacity: 1,
        });

        await event.validate();

        expect(event.attendeeIds).to.deep.equal(["user-jordan"]);
        expect(event.capacity).to.equal(1);
    });


    it("excludes the organizer from serialized attendee IDs", function () {
        const organizerId = "user-alex";
        const guestId = "user-jordan";

        const event = createEvent({
            organizerId,
            attendeeIds: [organizerId, guestId],
        });

        const result = serializeEvent(event);

        expect(result.attendeeIds).to.deep.equal([
            guestId,
        ]);

        expect(result.organizerId).to.equal(organizerId);
    });
});