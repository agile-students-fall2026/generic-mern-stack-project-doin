import { expect } from "chai";

import {
    normalizeCategory,
    validCapacity,
    validDate,
    validEventId,
    validImageUrl,
    validTime,
    validTimeRange,
    validTimezone,
    validateDiscoveryQuery,
    validateEventCreation,
    validateEventUpdate,
} from "../src/shared/eventValidation.js";

import {
    isEventOrganizer,
} from "../src/middleware/eventAuthorization.js";

describe("[Elize] Event Validation and Authorization", function () {
    function createEvent(changes = {}) {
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
            imageUrl: "/static/images/event-default.svg",
            organizerId: "user-alex",
            attendeeIds: [],
            status: "active",
            ...changes,
        };
    }

    it("accepts a valid calendar date", function () {
        expect(validDate("2026-12-10")).to.equal(true);
    });

    it("rejects an invalid calendar date", function () {
        expect(validDate("2026-02-30")).to.equal(false);
        expect(validDate("12/10/2026")).to.equal(false);
        expect(validDate(null)).to.equal(false);
    });

    it("validates HH:mm time values", function () {
        expect(validTime("15:30")).to.equal(true);
        expect(validTime("25:00")).to.equal(false);
        expect(validTime("3:30")).to.equal(false);
    });

    it("validates start and end time relationships", function () {
        expect(validTimeRange("15:00", "17:00")).to.equal(true);
        expect(validTimeRange("17:00", "15:00")).to.equal(false);
        expect(validTimeRange("15:00", "15:00")).to.equal(false);
    });

    it("validates supported timezones", function () {
        expect(validTimezone("America/New_York")).to.equal(true);
        expect(validTimezone("Invalid/Timezone")).to.equal(false);
        expect(validTimezone("")).to.equal(false);
    });

    it("normalizes event categories and aliases", function () {
        expect(normalizeCategory("sports")).to.equal("Sports");
        expect(normalizeCategory("Gaming")).to.equal("Games");
        expect(normalizeCategory("Arts")).to.equal("Art");
        expect(normalizeCategory("Unknown")).to.equal(null);
    });

    it("validates positive integer capacity", function () {
        expect(validCapacity(20)).to.equal(true);
        expect(validCapacity(0)).to.equal(false);
        expect(validCapacity(-1)).to.equal(false);
        expect(validCapacity(2.5)).to.equal(false);
        expect(validCapacity("20")).to.equal(false);
    });

    it("accepts supported image URLs", function () {
        expect(
            validImageUrl("/static/images/event-default.svg")
        ).to.equal(true);

        expect(
            validImageUrl("https://example.com/image.png")
        ).to.equal(true);
    });

    it("rejects invalid image URLs", function () {
        expect(validImageUrl("/static/images/..")).to.equal(false);
        expect(validImageUrl("https:example.com/image.png")).to.equal(false);
        expect(validImageUrl("ftp://example.com/image.png")).to.equal(false);
        expect(validImageUrl("https://user:pass@example.com/image.png")).to.equal(false);
    });

it("validates string event identifiers", function () {
    expect(validEventId("event-1")).to.equal(true);
    expect(validEventId("event-tennis")).to.equal(true);
    expect(validEventId("event-coffee")).to.equal(true);

    expect(
        validEventId("550e8400-e29b-41d4-a716-446655440000")
    ).to.equal(true);

    expect(
        validEventId("event-550e8400-e29b-41d4-a716-446655440000")
    ).to.equal(true);

    expect(validEventId("invalid-id")).to.equal(false);
    expect(validEventId("event-")).to.equal(false);
    expect(validEventId("event-hello world")).to.equal(false);
    expect(validEventId("507f1f77bcf86cd799439011")).to.equal(false);
    expect(validEventId("")).to.equal(false);
    expect(validEventId(null)).to.equal(false);
    expect(validEventId(123)).to.equal(false);
});

    it("accepts valid discovery parameters", function () {
        expect(
            validateDiscoveryQuery({
                search: "tennis",
                category: "Sports",
                location: "New York",
                date: "2026-12-10",
            })
        ).to.equal(null);
    });

    it("rejects invalid discovery parameter types", function () {
        expect(
            validateDiscoveryQuery({
                search: ["tennis", "basketball"],
            })
        ).to.equal("Invalid search filter.");
    });

    it("rejects an invalid discovery date", function () {
        expect(
            validateDiscoveryQuery({
                date: "2026-02-30",
            })
        ).to.equal("Invalid date filter.");
    });

    it("accepts valid event creation data", function () {
        const result = validateEventCreation(createEvent());

        expect(result.error).to.equal(undefined);
        expect(result.data.title).to.equal("Tennis Meetup");
    });

    it("rejects missing required event fields", function () {
        const result = validateEventCreation(
            createEvent({ title: "" })
        );

        expect(result.error).to.equal("Valid title is required.");
    });

    it("prevents protected fields from being included in creation data", function () {
        const result = validateEventCreation(
            createEvent({
                id: "fake-event",
                organizerId: "another-user",
                attendeeIds: ["another-user"],
                status: "cancelled",
            })
        );

        expect(result.data).not.to.have.property("id");
        expect(result.data).not.to.have.property("organizerId");
        expect(result.data).not.to.have.property("attendeeIds");
        expect(result.data).not.to.have.property("status");
    });

    it("accepts valid event updates", function () {
        const result = validateEventUpdate(
            { title: "Updated Tennis Meetup" },
            createEvent()
        );

        expect(result.data.title).to.equal("Updated Tennis Meetup");
    });

    it("rejects protected event field updates", function () {
        const event = createEvent();

        for (const field of [
            "id",
            "organizerId",
            "attendeeIds",
            "status",
        ]) {
            const result = validateEventUpdate(
                { [field]: "invalid" },
                event
            );

            expect(result.error).to.equal(`Cannot update ${field}.`);
        }
    });

    it("rejects invalid time relationships during updates", function () {
        const result = validateEventUpdate(
            { endTime: "14:00" },
            createEvent()
        );

        expect(result.error).to.equal("Invalid event time.");
    });

    it("recognizes the event organizer", function () {
        expect(
            isEventOrganizer(createEvent(), "user-alex")
        ).to.equal(true);
    });

    it("rejects users who are not the organizer", function () {
        expect(
            isEventOrganizer(createEvent(), "user-jordan")
        ).to.equal(false);
    });

    it("rejects missing user identities", function () {
        expect(
            isEventOrganizer(createEvent(), null)
        ).to.equal(false);
    });

    it("requires matching string organizer identifiers", function () {
    const event = createEvent({
        organizerId: "user-alex",
    });

    expect(
        isEventOrganizer(event, "user-alex")
    ).to.equal(true);

    expect(
        isEventOrganizer(event, "user-jordan")
    ).to.equal(false);

    expect(
        isEventOrganizer(event, 123)
    ).to.equal(false);

    expect(
        isEventOrganizer(event, "")
    ).to.equal(false);

    expect(
        isEventOrganizer({ organizerId: 123 }, "123")
    ).to.equal(false);
});

    it("rejects capacity below the current guest count", function () {
        const event = createEvent({
            attendeeIds: ["user-jordan", "user-sam"],
        });

        const result = validateEventUpdate(
            { capacity: 1 },
            event
        );

        expect(result.status).to.equal(409);
        expect(result.code).to.equal("CAPACITY_BELOW_GUEST_COUNT");
    });

    it("allows capacity equal to the current guest count", function () {
        const event = createEvent({
            attendeeIds: ["user-jordan", "user-sam"],
        });

        const result = validateEventUpdate(
            { capacity: 2 },
            event
        );

        expect(result.error).to.equal(undefined);
        expect(result.data.capacity).to.equal(2);
    });

    it("rejects invalid capacity during updates", function () {
        const result = validateEventUpdate(
            { capacity: -1 },
            createEvent()
        );

        expect(result.error)
            .to.equal("Capacity must be a positive integer.");
    });

    it("rejects attempts to change the MongoDB event ID", function () {
        const result = validateEventUpdate(
            { _id: "event-fake" },
            createEvent()
        );

        expect(result.error).to.equal("Cannot update _id.");
    });

    it("rejects blank authenticated user identifiers", function () {
        expect(
            isEventOrganizer(createEvent(), "   ")
        ).to.equal(false);
    });

    it("does not include category in title-only updates", function () {
        const result = validateEventUpdate(
            { title: "Updated Tennis Meetup" },
            createEvent()
        );

        expect(result.error).to.equal(undefined);
        expect(result.data).not.to.have.property("category");
    });

    it("does not include category in capacity-only updates", function () {
        const result = validateEventUpdate(
            { capacity: 25 },
            createEvent()
        );

        expect(result.error).to.equal(undefined);
        expect(result.data).not.to.have.property("category");
    });

    it("normalizes category when explicitly updated", function () {
        const result = validateEventUpdate(
            { category: "Gaming" },
            createEvent()
        );

        expect(result.error).to.equal(undefined);
        expect(result.data.category).to.equal("Games");
    });
});
