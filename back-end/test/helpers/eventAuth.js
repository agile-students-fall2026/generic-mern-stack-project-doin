import { randomUUID } from "node:crypto";
import Session from "../../src/models/Session.js";
import User from "../../src/models/User.js";
import {
  SESSION_LIFETIME_SECONDS,
  signSessionToken,
} from "../../src/shared/jwt.js";

export function mockEventAuthentication(app) {
  const originalFindSession = Session.findOne;
  const originalFindUser = User.findById;

  const sessions = new Map();

  Session.findOne = async (filter) => {
    const record = sessions.get(filter._id);
    return record?.userId === filter.userId
      ? record
      : null;
  };

  User.findById = (id) => ({
    select: async () => {
      if (!["user-alex", "user-jordan"].includes(id)) {
        return null;
      }

      return {
        id,
        _id: id,
        name: id,
        username: null,
        bio: "",
        location: "",
        imageUrl: "",
        interests: [],
        profileComplete: true,
        credentials: {
          salt: "a".repeat(32),
          hash: "b".repeat(128),
        },
      };
    },
  });

  return {
    cookie(userId) {
      const sessionId = randomUUID();
      const issuedAt = Math.floor(Date.now() / 1000);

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
        { userId, sessionId, issuedAt },
        app.locals.authConfig.jwtSecret
      );

      return `doin_session=${token}`;
    },

    restore() {
      Session.findOne = originalFindSession;
      User.findById = originalFindUser;
    },
  };
}
