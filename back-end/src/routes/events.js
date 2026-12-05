import { Router } from "express";
import Event from "../models/Event.js";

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

// Temporary authentication guard until issue #167 is integrated.
// Identity must come from verified server-side authentication.
function requireEventIdentity(req, res, next) {
    res.set("Cache-Control", "no-store");

    const userId = req.currentUser?.id;

    if (typeof userId !== "string" || !userId.trim()) {
        return sendEventError(
            res,
            401,
            "AUTH_REQUIRED",
            "Authentication is required."
        );
    }

    return next();
}

// Treat user search input as literal text.
function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// GET /api/events
router.get("/", requireEventIdentity, async (req, res, next) => {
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

    try {
        const filters = {
            status: "active",
        };

        if (search?.trim()) {
            const term = escapeRegex(search.trim());

            filters.$or = [
                {
                    title: {
                        $regex: term,
                        $options: "i",
                    },
                },
                {
                    location: {
                        $regex: term,
                        $options: "i",
                    },
                },
                {
                    category: {
                        $regex: term,
                        $options: "i",
                    },
                },
            ];
        }

        if (category?.trim()) {
            const normalizedCategory =
                normalizeCategory(category);

            if (!normalizedCategory) {
                return res.status(200).json([]);
            }

            filters.category = normalizedCategory;
        }

        if (location?.trim()) {
            filters.location = {
                $regex: escapeRegex(location.trim()),
                $options: "i",
            };
        }

        if (date?.trim()) {
            filters.date = date.trim();
        }

        const events = await Event.find(filters);

        return res.status(200).json(
            events.map(serializeEvent)
        );
    } catch (error) {
        return next(error);
    }
});

// GET /api/events/categories
router.get("/categories", (_req, res) => {
    return res.json(eventCategories);
});

// GET /api/events/timezones
router.get("/timezones", (_req, res) => {
    return res.json(timeZoneCatalog);
});

// GET /api/events/:eventId
router.get("/:eventId", requireEventIdentity, async (req, res, next) => {
    const { eventId } = req.params;

    if (!validEventId(eventId)) {
        return sendEventError(
            res,
            400,
            "VALIDATION_ERROR",
            "Invalid event ID."
        );
    }

    try {
        const event = await Event.findById(eventId);

        if (!event) {
            return sendEventError(
                res,
                404,
                "NOT_FOUND",
                "Event not found."
            );
        }

        return res.status(200).json(
            serializeEvent(event)
        );
    } catch (error) {
        return next(error);
    }
});

export default router;