import { assertTestConnection } from "./database.js";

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