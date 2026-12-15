import { DEFAULT_EVENT_ZONE, eventEndTimestamp } from "./eventTiming.js";

export const eventEndedError = {
  status: 409,
  code: "EVENT_ENDED",
  message: "This event has ended.",
};

export function beforeEventEnd(event) {
  return {
    date: event.date,
    endTime: event.endTime,
    $and: [
      // Compare the stored zone spelling without Mongoose canonicalizing legacy aliases.
      { $expr: { $eq: [{ $ifNull: ["$timezone", DEFAULT_EVENT_ZONE] }, { $literal: event.timezone ?? DEFAULT_EVENT_ZONE }] } },
      // Check the clock at the atomic write, even if validation crossed the end time.
      { $expr: { $lt: ["$$NOW", new Date(eventEndTimestamp(event))] } },
    ],
  };
}
