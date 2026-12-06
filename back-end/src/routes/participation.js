import { Router } from "express";
import Event from "../models/Event.js";

import { requireAuth } from "../middleware/requireAuth.js";

import { authorizeGuestParticipation,} from "../middleware/participationAuthorization.js";

import {isValidEventId,sendError,} from "../shared/participationValidation.js";

import { serializeEvent,} from "../shared/serializers.js";

// Temporary imports for My Events (#184).
import { store } from "../data/store.js";
import { requireMockUser } from "../middleware/mockIdentity.js";
import { guestIds } from "../shared/eventFields.js";

const router = Router();

function sendRouteError(res, error) {
  return sendError(
    res,
    error.status,
    error.code,
    error.message
  );
}

function validateRsvp(event, userId) {
  if (!event) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message: "Event not found.",
    };
  }

  if (event.status !== "active") {
    return {
      status: 409,
      code: "EVENT_UNAVAILABLE",
      message:
        "This event is not available for registration.",
    };
  }

  const authorization =
    authorizeGuestParticipation(event, userId);

  if (authorization) {
    return authorization;
  }

  if (event.attendeeIds.includes(userId)) {
    return {
      status: 409,
      code: "ALREADY_REGISTERED",
      message: "You have already joined this event.",
    };
  }

  if (event.attendeeIds.length >= event.capacity) {
    return {
      status: 409,
      code: "EVENT_FULL",
      message: "This event is full.",
    };
  }

  return null;
}


// POST /api/events/:eventId/rsvp
router.post(
  "/events/:eventId/rsvp",
  requireAuth,
  async (req, res) => {
    const { eventId } = req.params;
    const userId = req.currentUser.id;

    if (!isValidEventId(eventId)) {
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "Invalid event identifier."
      );
    }

    const updatedEvent = await Event.findOneAndUpdate(
      {
        _id: eventId,

        status: "active",

        organizerId: {
          $ne: userId,
        },

        attendeeIds: {
          $ne: userId,
        },

        $expr: {
          $lt: [
            { $size: "$attendeeIds" },
            "$capacity",
          ],
        },
      },
      {
        $addToSet: {
          attendeeIds: userId,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (updatedEvent) {
      return res.status(200).json(
        serializeEvent(updatedEvent)
      );
    }

    // Determine why the conditional update failed.
    const event = await Event.findById(eventId);

    const error = validateRsvp(event, userId);

    if (error) {
      return sendRouteError(res, error);
    }

    return sendError(
      res,
      409,
      "EVENT_CONFLICT",
      "The event changed. Please try again."
    );
  }
);


// DELETE /api/events/:eventId/rsvp
router.delete(
  "/events/:eventId/rsvp",
  requireAuth,
  async (req, res) => {
    const { eventId } = req.params;
    const userId = req.currentUser.id;

    if (!isValidEventId(eventId)) {
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "Invalid event identifier."
      );
    }

    const updatedEvent = await Event.findOneAndUpdate(
      {
        _id: eventId,

        organizerId: {
          $ne: userId,
        },

        attendeeIds: userId,
      },
      {
        $pull: {
          attendeeIds: userId,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (updatedEvent) {
      return res.status(200).json(
        serializeEvent(updatedEvent)
      );
    }

    const event = await Event.findById(eventId);

    const authorization =
      authorizeGuestParticipation(event, userId);

    if (authorization) {
      return sendRouteError(res, authorization);
    }

    if (!event.attendeeIds.includes(userId)) {
      return sendError(
        res,
        409,
        "NOT_REGISTERED",
        "You have not joined this event."
      );
    }

    return sendError(
      res,
      409,
      "EVENT_CONFLICT",
      "The event changed. Please try again."
    );
  }
);


router.get("/users/:userId/events", requireMockUser, (req, res) => {
  const { userId } = req.params;
  const { type } = req.query;

  // Check if the user exists
  const user = store.users.find((u) => u.id === userId);

  if (!user) {
    return res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "User not found."
      }
    });
  }

  // Users can only view their own My Events
  if (req.currentUser.id !== userId) {
    return res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "You can only view your own events."
      }
    });
  }

  // Validate the event filter
  if (type && type !== "joined" && type !== "hosting") {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid event filter."
      }
    });
  }

  // Find active events the user joined or is hosting
  const events = store.events.filter((event) => {
  if (event.status !== "active") return false;

  const joined = guestIds(event).includes(userId);
  const hosting = event.organizerId === userId;

  if (type === "joined") return joined;
  if (type === "hosting") return hosting;

  return joined || hosting;

});

return res.status(200).json(events.map(serializeEvent));
});

export default router;
