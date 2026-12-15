
import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import Event from "../models/Event.js";
import { beforeEventEnd, eventEndedError } from "../shared/eventCompletion.js";
import { hasEventEnded } from "../shared/eventTiming.js";
import { guestIds } from "../shared/eventFields.js";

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

function authenticationRequired(_req, res) {
    return sendEventError(
        res,
        401,
        "AUTH_REQUIRED",
        "Authentication is required."
    );
}

function sendEventEnded(res) {
    return sendEventError(res, eventEndedError.status, eventEndedError.code, eventEndedError.message);
}

async function findAuthorizedEvent(req, res) {
    const userId = req.currentUser?.id;

    if (typeof userId !== "string" || !userId.trim()) {
        authenticationRequired(req, res);
        return null;
    }

    if (!validEventId(req.params.eventId)) {
        sendEventError(
            res,
            400,
            "VALIDATION_ERROR",
            "Invalid event ID."
        );

        return null;
    }

    const event = await Event.findById(req.params.eventId);

    if (!event) {
        sendEventError(
            res,
            404,
            "NOT_FOUND",
            "Event not found."
        );

        return null;
    }

    if (!isEventOrganizer(event, userId)) {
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
export async function updateEvent(req, res, next) {
    try {
        const event = await findAuthorizedEvent(req, res);

        if (!event) return;

        if (event.status !== "active") {
            return sendEventError(
                res,
                409,
                "EVENT_UNAVAILABLE",
                "Cancelled events cannot be edited."
            );
        }
        if (hasEventEnded(event)) return sendEventEnded(res);

        const result = validateEventUpdate(req.body, event);

        if (result.error) {
            return sendEventError(
                res,
                result.status ?? 400,
                result.code ?? "VALIDATION_ERROR",
                result.error
            );
        }

        const existing = event.toObject();
        const attendeeIds = guestIds(existing);
        const changes = { ...result.data };

        // Remove legacy organizer entries only if the original snapshot still matches.
        if (attendeeIds.length !== existing.attendeeIds.length) {
            changes.attendeeIds = attendeeIds;
        }

        // Validate the complete resulting document.
        const candidate = new Event({
            ...existing,
            ...changes,
        });

        try {
            await candidate.validate();
        } catch (error) {
            if (error.name !== "ValidationError") {
                throw error;
            }

            return sendEventError(
                res,
                400,
                "VALIDATION_ERROR",
                error.message
            );
        }

        // Match the validated snapshot to prevent concurrent
        // edits or RSVP changes from invalidating the update.
        const filter = {
            _id: event._id,
            organizerId: req.currentUser.id,
            status: "active",
            title: existing.title,
            description: existing.description,
            startTime: existing.startTime,
            ...beforeEventEnd(existing),
            location: existing.location,
            category: existing.category,
            imageUrl: existing.imageUrl,
            capacity: existing.capacity,
            attendeeIds: [...existing.attendeeIds],
        };

        const updatedEvent = await Event.findOneAndUpdate(
            filter,
            { $set: changes },
            { new: true }
        );

        if (!updatedEvent) {
            if (hasEventEnded(event)) return sendEventEnded(res);
            return sendEventError(
                res,
                409,
                "EVENT_CONFLICT",
                "The event changed during editing. Please try again."
            );
        }

        return res.status(200).json(
            serializeEvent(updatedEvent)
        );
    } catch (error) {
        return next(error);
    }
}

// DELETE /api/events/:eventId
export async function cancelEvent(req, res, next) {
    try {
        const event = await findAuthorizedEvent(req, res);

        if (!event) return;

        if (event.status !== "active") {
            return sendEventError(
                res,
                409,
                "EVENT_UNAVAILABLE",
                "This event is already cancelled."
            );
        }
        if (hasEventEnded(event)) return sendEventEnded(res);

        const cancelledEvent = await Event.findOneAndUpdate(
            {
                _id: event._id,
                organizerId: req.currentUser.id,
                status: "active",
                ...beforeEventEnd(event),
            },
            {
                $set: {
                    status: "cancelled",
                },
            },
            { new: true }
        );

        if (!cancelledEvent) {
            if (hasEventEnded(event)) return sendEventEnded(res);
            return sendEventError(
                res,
                409,
                "EVENT_UNAVAILABLE",
                "This event is no longer active."
            );
        }

        return res.status(200).json(
            serializeEvent(cancelledEvent)
        );
    } catch (error) {
        return next(error);
    }
}

router.patch("/events/:eventId", requireAuth, updateEvent);
router.delete("/events/:eventId", requireAuth, cancelEvent);

export default router;
