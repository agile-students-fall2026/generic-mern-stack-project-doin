import { seeds } from "./seeds.js";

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