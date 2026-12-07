import { Router } from "express";
import { store } from "../data/store.js";

import {
    serializeEvent,
} from "../shared/serializers.js";

import {
    timeZoneCatalog,
} from "../shared/timeZones.js";

import {
    eventCategories,
    normalizeCategory,
    sendEventError,
    validateDiscoveryQuery,
    validEventId,
} from "../shared/eventValidation.js";

const router = Router();

router.get("/", (req, res) => {
    const { search, category, location, date } = req.query;

    const error = validateDiscoveryQuery(req.query);

    if (error) {
        return sendEventError(
            res,
            400,
            "VALIDATION_ERROR",
            error
        );
    }

    let events = store.events.filter(
        (event) => event.status === "active"
    );

    if (search?.trim()) {
        const term = search.trim().toLowerCase();

        events = events.filter((event) =>
            [event.title, event.location, event.category].some(
                (value) => value.toLowerCase().includes(term)
            )
        );
    }

    if (category?.trim()) {
        const normalizedCategory = normalizeCategory(category);

        events = events.filter(
            (event) => event.category === normalizedCategory
        );
    }

    if (location?.trim()) {
        const term = location.trim().toLowerCase();

        events = events.filter((event) =>
            event.location.toLowerCase().includes(term)
        );
    }

    if (date?.trim()) {
        const selectedDate = date.trim();

        events = events.filter(
            (event) => event.date === selectedDate
        );
    }

    return res.status(200).json(
        events.map(serializeEvent)
    );
});

router.get("/categories", (_req, res) => {
    return res.json(eventCategories);
});

router.get("/timezones", (_req, res) => {
    return res.json(timeZoneCatalog);
});

router.get("/:eventId", (req, res) => {
    if (!validEventId(req.params.eventId)) {
        return sendEventError(
            res,
            400,
            "VALIDATION_ERROR",
            "Invalid event ID."
        );
    }

    const event = store.events.find(
        (item) => item.id === req.params.eventId
    );

    if (!event) {
        return sendEventError(
            res,
            404,
            "NOT_FOUND",
            "Event not found."
        );
    }

    return res.json(serializeEvent(event));
});

export default router;