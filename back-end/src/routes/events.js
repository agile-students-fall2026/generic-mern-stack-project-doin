import { Router } from "express";
import Event from "../models/Event.js";
import { hasEventEnded } from "../shared/eventTiming.js";
import { matchInterestLabels } from "../shared/interestCatalog.js";
import { requireAuth } from "../middleware/requireAuth.js";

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

// Treat user search input as literal text.
function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// GET /api/events
router.get("/", requireAuth, async (req, res, next) => {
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

        const text = search?.trim();
        if (text) {
            const term = escapeRegex(text);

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

            const categories = matchInterestLabels(eventCategories, text);
            if (categories.length) filters.$or.push({ category: { $in: categories } });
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
        const now = Date.now();

        return res.status(200).json(
            events.filter((event) => !hasEventEnded(event, now)).map(serializeEvent)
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
router.get("/:eventId", requireAuth, async (req, res, next) => {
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
