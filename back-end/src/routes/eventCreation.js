import { Router } from "express";
import Event from "../models/Event.js";
import { serializeEvent } from "../shared/serializers.js";

import {
  sendEventError,
  validateEventCreation,
} from "../shared/eventValidation.js";

const router = Router();

export async function createEvent(req, res, next) {
    const organizerId = req.currentUser?.id;

    if (
        typeof organizerId !== "string" ||
        !organizerId.trim()
    ) {
        return sendEventError(
            res,
            401,
            "AUTH_REQUIRED",
            "Authentication is required."
        );
    }

    const result = validateEventCreation(req.body ?? {});

    if (result.error) {
        return sendEventError(
            res,
            400,
            "VALIDATION_ERROR",
            result.error
        );
    }

    try {
        const newEvent = await Event.create({
            ...result.data,
            organizerId,
            attendeeIds: [],
            status: "active",
        });

        return res.status(201).json(
            serializeEvent(newEvent)
        );
    } catch (error) {
        return next(error);
    }
}

// Keep creation protected until shared JWT middleware
// from issue #167 is available.
router.post("/events", (_req, res) => {
    return sendEventError(
        res,
        401,
        "AUTH_REQUIRED",
        "Authentication is required."
    );
});

export default router;