import { normalizeEventImage } from "./eventFields.js";
import { normalizeTimeZone } from "./timeZones.js";

export const eventCategories = [
    "Art",
    "Food",
    "Games",
    "Music",
    "Social",
    "Sports",
];

export function validDate(date) {
    if (
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
        return false;
    }

    const parsed = new Date(`${date}T00:00:00Z`);

    return (
        !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().slice(0, 10) === date
    );
}

export function validTime(time) {
    return (
        typeof time === "string" &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    );
}

export function validTimeRange(startTime, endTime) {
    return (
        validTime(startTime) &&
        validTime(endTime) &&
        endTime > startTime
    );
}

export function validTimezone(timezone) {
    return normalizeTimeZone(timezone) !== null;
}

export function normalizeCategory(category) {
    if (typeof category !== "string") return null;

    const input = category.trim().toLowerCase();

    const aliases = {
        arts: "art",
        gaming: "games",
    };

    const normalized = Object.hasOwn(aliases, input)
        ? aliases[input]
        : input;

    return (
        eventCategories.find(
            (item) => item.toLowerCase() === normalized
        ) ?? null
    );
}

export function validCapacity(capacity) {
    return Number.isInteger(capacity) && capacity > 0;
}

export function validImageUrl(image) {
    return normalizeEventImage(image) !== null;
}

export function validEventId(id) {
    if (typeof id !== "string") {
        return false;
    }

    const uuidPattern =
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    const legacyPattern =
        /^event-[a-zA-Z0-9_-]+$/;

    return uuidPattern.test(id) || legacyPattern.test(id);
}

export function validateDiscoveryQuery(query) {
    const fields = [
        "search",
        "category",
        "location",
        "date",
    ];

    for (const field of fields) {
        const value = query[field];

        if (
            value !== undefined &&
            typeof value !== "string"
        ) {
            return `Invalid ${field} filter.`;
        }
    }

    if (
        query.date?.trim() &&
        !validDate(query.date.trim())
    ) {
        return "Invalid date filter.";
    }

    return null;
}

export function sendEventError(res, status, code, message) {
    return res.status(status).json({
        error: { code, message },
    });
}

export function validateEventCreation(body) {
    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body)
    ) {
        return { error: "Invalid event data." };
    }

    const {
        title,
        description,
        date,
        startTime,
        endTime,
        location,
        category,
        timezone = "America/New_York",
        capacity = 20,
        imageUrl = "/static/images/event-default.svg",
    } = body;

    const required = {
        title,
        description,
        date,
        startTime,
        endTime,
        location,
        category,
    };

    for (const [field, value] of Object.entries(required)) {
        if (typeof value !== "string" || !value.trim()) {
            return {
                error: `Valid ${field} is required.`,
            };
        }
    }

    if (!validDate(date)) {
        return { error: "Invalid event date." };
    }

    if (!validTimeRange(startTime, endTime)) {
        return { error: "Invalid event time." };
    }

    const timeZone = normalizeTimeZone(timezone);

    if (!timeZone) {
        return { error: "Invalid timezone." };
    }

    const normalizedCategory = normalizeCategory(category);

    if (!normalizedCategory) {
        return { error: "Invalid event category." };
    }

    if (!validCapacity(capacity)) {
        return {
            error: "Capacity must be a positive integer.",
        };
    }

    const image = normalizeEventImage(imageUrl);

    if (image === null) {
        return { error: "Invalid image URL." };
    }

    return {
        data: {
            title: title.trim(),
            description: description.trim(),
            date,
            startTime,
            endTime,
            timezone: timeZone,
            location: location.trim(),
            category: normalizedCategory,
            capacity,
            imageUrl: image,
        },
    };
}

export function validateEventUpdate(body, event) {
    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length === 0
    ) {
        return {
            error: "Provide at least one event field to update.",
        };
    }

    const allowedFields = [
        "title",
        "description",
        "date",
        "startTime",
        "endTime",
        "timezone",
        "location",
        "category",
        "capacity",
        "imageUrl",
    ];

    const changes = {};

    for (const [field, value] of Object.entries(body)) {
        if (!allowedFields.includes(field)) {
            return {
                error: `Cannot update ${field}.`,
            };
        }

        if (
            field !== "capacity" &&
            field !== "imageUrl" &&
            (typeof value !== "string" || !value.trim())
        ) {
            return {
                error: `Valid ${field} is required.`,
            };
        }

        changes[field] =
            typeof value === "string" ? value.trim() : value;
    }

    const existing = typeof event.toObject === "function"
        ? event.toObject()
        : event;

    const updated = {
        ...existing,
        ...changes,
    };

    if (!validDate(updated.date)) {
        return { error: "Invalid event date." };
    }

    if (!validTimeRange(updated.startTime, updated.endTime)) {
        return { error: "Invalid event time." };
    }

    const timeZone = normalizeTimeZone(updated.timezone);

    if (!timeZone) {
        return { error: "Invalid timezone." };
    }

    if (Object.hasOwn(changes, "capacity")) {
        if (!validCapacity(updated.capacity)) {
            return {
                error: "Capacity must be a positive integer.",
            };
        }

        const guests = existing.attendeeIds.filter(
            (id) => String(id) !== String(existing.organizerId)
        );

        if (updated.capacity < guests.length) {
            return {
                status: 409,
                code: "CAPACITY_BELOW_GUEST_COUNT",
                error: "Capacity cannot be below the current guest count.",
            };
        }
    }

    if (Object.hasOwn(changes, "imageUrl")) {
        const image = normalizeEventImage(body.imageUrl);

        if (image === null) {
            return { error: "Invalid image URL." };
        }

        changes.imageUrl = image;
    }

    const normalizedCategory = normalizeCategory(
        updated.category
    );

    if (!normalizedCategory) {
        return { error: "Invalid event category." };
    }

    if (Object.hasOwn(changes, "category")) {
        changes.category = normalizedCategory;
    }

    if (Object.hasOwn(changes, "timezone")) {
        changes.timezone = timeZone;
    }

    return { data: changes };
}