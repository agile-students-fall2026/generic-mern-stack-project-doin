import {
  getUserFixtures,
  getEventFixtures,
  getConnectionRequestFixtures,
} from "../src/data/databaseFixtures.js";
export function assertSafeDevelopmentDatabase(databaseName) {
  if (process.env.NODE_ENV !== "development") {
    throw new Error("Development seeding requires NODE_ENV=development");
  }

  if (databaseName !== "doin_dev") {
    throw new Error("Development seeding requires the doin_dev database");
  }
}

export async function seedCollection(Model, documents) {
  for (const document of documents) {
    const { _id, ...fields } = document;

    await Model.updateOne(
      { _id },
      { $setOnInsert: fields },
      {
        upsert: true,
        runValidators: true,
      }
    );
  }
}
export async function seedDevelopmentDatabase({
  User,
  Event,
  ConnectionRequest,
}) {
  if (process.env.NODE_ENV !== "development") {
    throw new Error("Development seeding requires NODE_ENV=development");
  }

  const connection = User.db;

  if (!connection || connection.readyState !== 1) {
    throw new Error("Development database is not connected");
  }

  assertSafeDevelopmentDatabase(connection.name);

  if (
    Event.db !== connection ||
    ConnectionRequest.db !== connection
  ) {
    throw new Error("Models must use the same database connection");
  }

  await seedCollection(User, getUserFixtures());
  await seedCollection(Event, getEventFixtures());
  await seedCollection(
    ConnectionRequest,
    getConnectionRequestFixtures()
  );
}