import { assertTestConnection } from "./database.js";
import { randomUUID } from "node:crypto";
import User from "../../src/models/User.js";

import {
  getUserFixtures,
  getEventFixtures,
  getConnectionRequestFixtures,
} from "../../src/data/databaseFixtures.js";

export {
  toDatabaseDocument,
  getUserFixtures,
  getEventFixtures,
  getConnectionRequestFixtures,
} from "../../src/data/databaseFixtures.js";

// Active-event tests use the same November calendar as the canonical seed dates.
export function getFutureEventFixtures() {
  return getEventFixtures().map((event) => ({ ...event, date: event.date.replace(/^2026-/, "2054-") }));
}

export async function seedTestDatabase({
  User,
  Event,
  ConnectionRequest,
}) {
  assertTestConnection(User.db);
  assertTestConnection(Event.db);
  assertTestConnection(ConnectionRequest.db);

  await User.insertMany(getUserFixtures());
  await Event.insertMany(getEventFixtures());

  const requests = getConnectionRequestFixtures();

  if (requests.length > 0) {
    await ConnectionRequest.insertMany(requests);
  }
}
export async function createAuthenticatedTestUser(overrides = {}) {
  assertTestConnection(User.db);

  const id = randomUUID();

  return User.create({
    name: "Authenticated Test User",
    email: `test-${id}@example.com`,
    username: `test-${id}`,
    bio: "",
    location: "New York, NY",
    interests: ["Music"],
    profileComplete: true,
    credentials: {
      salt: "test-only-salt",
      hash: "test-only-hash",
    },
    ...overrides,
    _id: id,
  });
}