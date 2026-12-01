import { Router } from "express";
import { randomUUID } from "node:crypto";
import { store } from "../data/store.js";
import { requireMockUser } from "../middleware/mockIdentity.js";

import {
  sendEventError,
  validateEventCreation,
} from "../shared/eventValidation.js";

const router = Router();

router.post("/events", requireMockUser, (req, res) => {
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