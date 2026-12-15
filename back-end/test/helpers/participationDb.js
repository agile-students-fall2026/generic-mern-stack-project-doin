import { mock } from "node:test";
import { randomUUID } from "node:crypto";

import User from "../../src/models/User.js";
import Session from "../../src/models/Session.js";
import Event from "../../src/models/Event.js";

import { seeds } from "../../src/data/seeds.js";

import {
  signSessionToken,
  SESSION_LIFETIME_SECONDS,
} from "../../src/shared/jwt.js";

export function mockParticipationDatabase(app) {
  const users = new Map();
  const sessions = new Map();
  const events = new Map();
  const mocks = [];

  for (const seed of seeds.users) {
    const { id, ...fields } = seed;

    users.set(id, {
      _id: id,
      ...structuredClone(fields),
      credentials: {
        salt: "test-salt",
        hash: "test-hash",
      },
    });
  }

  function stub(target, method, implementation) {
    const mocked = mock.method(
      target,
      method,
      implementation
    );

    mocks.push(mocked);

    return mocked;
  }

  function createEvent(changes = {}) {
    const event = new Event({
      _id: "event-test",
      title: "Test Event",
      description: "Event for participation tests",
      date: "2054-12-10",
      startTime: "15:00",
      endTime: "17:00",
      timezone: "America/New_York",
      location: "New York",
      category: "Sports",
      organizerId: "user-alex",
      attendeeIds: [],
      capacity: 10,
      status: "active",
      ...changes,
    });

    const record = event.toObject();

    events.set(record._id, record);

    return record;
  }

  function matches(record, filter) {
    return Object.entries(filter).every(
      ([field, value]) => {
        if (field === "$or") {
          return value.some((condition) =>
            matches(record, condition)
          );
        }

        if (field === "$and") {
          return value.every((condition) => matches(record, condition));
        }

        if (field === "$expr") {
          if (value.$eq?.[0]?.$ifNull?.[0] === "$timezone") {
            return (record.timezone ?? value.$eq[0].$ifNull[1]) === value.$eq[1].$literal;
          }
          if (value.$lt) {
            const [left, right] = value.$lt;
            if (left === "$$NOW") return Date.now() < right;
            const filter = left.$size?.$filter;

            if (
              filter?.input === "$attendeeIds" &&
              filter?.as === "attendee" &&
              filter?.cond?.$ne?.[0] === "$$attendee" &&
              filter?.cond?.$ne?.[1] === "$organizerId" &&
              right === "$capacity"
            ) {
              const guestCount = record.attendeeIds.filter(
                (id) => id !== record.organizerId
            ).length;
            return guestCount < record.capacity;
              
            }
          }

          throw new Error("Unsupported test expression");
        }

        if (
          value &&
          typeof value === "object" &&
          "$ne" in value
        ) {
          if (Array.isArray(record[field])) {
            return !record[field].includes(value.$ne);
          }

          return record[field] !== value.$ne;
        }

        if (Array.isArray(record[field])) {
          return record[field].includes(value);
        }

        return record[field] === value;
      }
    );
  }

  function hydrate(record) {
    return record
      ? Event.hydrate(structuredClone(record))
      : null;
  }

  stub(User, "findById", (id) => ({
    select: async () => {
      const user = users.get(id);

      return user
        ? User.hydrate(structuredClone(user))
        : null;
    },
  }));

  stub(User, "exists", async ({ _id }) => {
    const user = users.get(_id);

    return user ? { _id: user._id } : null;
  });

  stub(Session, "findOne", async (filter) => {
    const session = sessions.get(filter._id);

    if (
      !session ||
      session.userId !== filter.userId
    ) {
      return null;
    }

    return structuredClone(session);
  });

  stub(Event, "findById", async (id) => {
    return hydrate(events.get(id));
  });

  stub(Event, "find", async (filter) => {
    return [...events.values()]
      .filter((record) => matches(record, filter))
      .map(hydrate);
  });

  stub(
    Event,
    "findOneAndUpdate",
    async (filter, update, options) => {
      const existing = [...events.values()].find(
        (record) => matches(record, filter)
      );

      if (!existing) return null;

      const updated = structuredClone(existing);

      if (update.$addToSet?.attendeeIds) {
        const userId = update.$addToSet.attendeeIds;

        if (!updated.attendeeIds.includes(userId)) {
          updated.attendeeIds.push(userId);
        }
      }

      if (update.$pull?.attendeeIds) {
        const userId = update.$pull.attendeeIds;

        updated.attendeeIds =
          updated.attendeeIds.filter(
            (id) => id !== userId
          );
      }

      // Simulate a single atomic document update.
      events.set(existing._id, updated);

      return options?.returnDocument === "after"
        ? hydrate(updated)
        : hydrate(existing);
    }
  );

  function cookieFor(userId) {
    const issuedAt = Math.floor(Date.now() / 1000);
    const sessionId = randomUUID();

    sessions.set(sessionId, {
      _id: sessionId,
      userId,
      createdAt: new Date(issuedAt * 1000),
      expiresAt: new Date(
        (issuedAt + SESSION_LIFETIME_SECONDS) * 1000
      ),
      revokedAt: null,
    });

    const token = signSessionToken(
      {
        userId,
        sessionId,
        issuedAt,
      },
      app.locals.authConfig.jwtSecret
    );

    return `doin_session=${token}`;
  }

  createEvent();

  return {
    users,
    sessions,
    events,
    createEvent,
    cookieFor,

    restore() {
      for (const method of mocks.reverse()) {
        method.mock.restore();
      }
    },
  };
}
