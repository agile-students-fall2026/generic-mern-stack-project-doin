import { Router } from "express";
import { store } from "../data/store.js";
import { requireAuth } from "../middleware/requireAuth.js";

import {
  sendEventError,
  validateEventUpdate,
  validEventId,
} from "../shared/eventValidation.js";

import {
  isEventOrganizer,
} from "../middleware/eventAuthorization.js";

import {
  serializeEvent,
} from "../shared/serializers.js";

const router = Router();

function findEvent(req, res) {
    if (!validEventId(req.params.eventId)) {
        sendEventError(
            res,
            400,
            "VALIDATION_ERROR",
            "Invalid event ID."
        );

        return null;
    }

    const event = store.events.find(
        (item) => item.id === req.params.eventId
    );

    if (!event) {
        sendEventError(
            res,
            404,
            "NOT_FOUND",
            "Event not found."
        );

        return null;
    }

    if (!isEventOrganizer(event, req.currentUser.id)) {
        sendEventError(
            res,
            403,
            "FORBIDDEN",
            "Only the event organizer can make changes."
        );

        return null;
    }

    return event;
}

// PATCH /api/events/:eventId
router.patch("/events/:eventId", requireAuth, (req, res) => {
    const event = findEvent(req, res);

    if (!event) return;

    if (event.status !== "active") {
        return sendEventError(
            res,
            409,
            "EVENT_UNAVAILABLE",
            "Cancelled events cannot be edited."
        );
    }

    const result = validateEventUpdate(req.body, event);

    if (result.error) {
        return sendEventError(
            res,
            result.status ?? 400,
            result.code ?? "VALIDATION_ERROR",
            result.error
        );
    }

    Object.assign(event, result.data);

    return res.status(200).json(
        serializeEvent(event)
    );
});

// DELETE /api/events/:eventId
router.delete("/events/:eventId", requireAuth, (req, res) => {
    const event = findEvent(req, res);

    if (!event) return;

    if (event.status !== "active") {
        return sendEventError(
            res,
            409,
            "EVENT_UNAVAILABLE",
            "This event is already cancelled."
        );
    }

    event.status = "cancelled";

    return res.status(200).json(
        serializeEvent(event)
    );
});

export default router;