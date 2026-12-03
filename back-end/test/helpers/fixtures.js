import { seeds } from "../../src/data/seeds.js";
import { assertTestConnection } from "./database.js";

export function toDatabaseDocument(record) {
  const { id, ...fields } = structuredClone(record);

  return {
    _id: id,
    ...fields,
  };
}

export function getUserFixtures() {
  return seeds.users.map(toDatabaseDocument);
}

export function getEventFixtures() {
  return seeds.events.map(toDatabaseDocument);
}

export function getConnectionRequestFixtures() {
  return seeds.connectionRequests.map(toDatabaseDocument);
}
export async function seedTestDatabase({
  User,
  Event,
  ConnectionRequest,
}) {
  await User.insertMany(getUserFixtures());
  await Event.insertMany(getEventFixtures());

  const requests = getConnectionRequestFixtures();

  if (requests.length > 0) {
    await ConnectionRequest.insertMany(requests);
  }
}