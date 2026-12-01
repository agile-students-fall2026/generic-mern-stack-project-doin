import { Router } from "express";
import { store } from "../data/store.js";

import {
    eventCategories,
    normalizeCategory,
    sendEventError,
    validateDiscoveryQuery,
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

    // Search title, location, and category.
    if (search?.trim()) {
        const term = search.trim().toLowerCase();

        events = events.filter((event) =>
            [event.title, event.location, event.category].some(
                (value) => value.toLowerCase().includes(term)
            )
        );
    }

    // Filter by category.
    if (category?.trim()) {
        const normalizedCategory = normalizeCategory(category);

        events = events.filter(
            (event) => event.category === normalizedCategory
        );
    }

    // Filter by location.
    if (location?.trim()) {
        const term = location.trim().toLowerCase();

        events = events.filter((event) =>
            event.location.toLowerCase().includes(term)
        );
    }

    // Filter by date.
    if (date?.trim()) {
        const selectedDate = date.trim();

        events = events.filter(
            (event) => event.date === selectedDate
        );
    }

    return res.status(200).json(events);
});

// Get supported event categories.
router.get("/categories", (_req, res) => {
    return res.json(eventCategories);
});

// Get details of one event using its ID.
router.get("/:eventId", (req, res) => {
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

    return res.json(event);
});

export default router;