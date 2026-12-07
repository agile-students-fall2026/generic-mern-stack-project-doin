import { Router } from "express";
import { randomUUID } from "node:crypto";
import { store } from "../data/store.js";
import { requireAuth } from "../middleware/requireAuth.js";

import {
  sendEventError,
  validateEventCreation,
} from "../shared/eventValidation.js";

const router = Router();

router.post("/events", requireAuth, (req, res) => {
    const result = validateEventCreation(req.body ?? {});

    if (result.error) {
        return sendEventError(
            res,
            400,
            "VALIDATION_ERROR",
            result.error
        );
    }

    const newEvent = {
        id: `event-${randomUUID()}`,
        ...result.data,
        organizerId: req.currentUser.id,
        attendeeIds: [],
        status: "active",
    };

    store.events.push(newEvent);

    return res.status(201).json(newEvent);
});

export default router;