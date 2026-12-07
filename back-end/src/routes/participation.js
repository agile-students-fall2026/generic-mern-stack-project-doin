import { Router } from "express";

import Event from "../models/Event.js";
import User from "../models/User.js";

import { requireAuth } from "../middleware/requireAuth.js";

import {authorizeGuestParticipation,authorizeOwner,} from "../middleware/participationAuthorization.js";

import {isValidEventId,isValidUserId,isValidMyEventsFilter,sendError,} from "../shared/participationValidation.js";

import {serializeEvent,} from "../shared/serializers.js";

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

    const guestCount = event.attendeeIds.filter(
    (id) => id !== event.organizerId
  ).length;

  if (guestCount >= event.capacity) {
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
    {
      $size: {
        $filter: {
          input: "$attendeeIds",
          as: "attendee",
          cond: {
            $ne: ["$$attendee", "$organizerId"],
          },
        },
      },
    },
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


// GET /api/users/:userId/events
// Retrieve events joined or hosted by the current user.
router.get(
  "/users/:userId/events",
  requireAuth,
  async (req, res) => {
    const { userId } = req.params;
    const { type } = req.query;

    if (!isValidUserId(userId)) {
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "Invalid user identifier."
      );
    }

    const user = await User.exists({
      _id: userId,
    });

    if (!user) {
      return sendError(
        res,
        404,
        "NOT_FOUND",
        "User not found."
      );
    }

    const authorization = authorizeOwner(
      req.currentUser.id,
      userId,
      "You can only view your own events."
    );

    if (authorization) {
      return sendRouteError(res, authorization);
    }

    if (!isValidMyEventsFilter(type)) {
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "Invalid event filter."
      );
    }

    const filter = {
      status: "active",
    };

    if (type === "joined") {
      filter.attendeeIds = userId;
      filter.organizerId = { $ne: userId };
    } else if (type === "hosting") {
      filter.organizerId = userId;
    } else {
      filter.$or = [
        { organizerId: userId },
        { attendeeIds: userId },
      ];
    }

    const events = await Event.find(filter);

    return res.status(200).json(
      events.map(serializeEvent)
    );
  }
);

export default router;
