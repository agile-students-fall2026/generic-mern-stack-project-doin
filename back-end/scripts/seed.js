import {
  getUserFixtures,
  getEventFixtures,
  getConnectionRequestFixtures,
} from "../test/helpers/fixtures.js";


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

  await seedCollection(User, getUserFixtures());
  await seedCollection(Event, getEventFixtures());
  await seedCollection(
    ConnectionRequest,
    getConnectionRequestFixtures()
  );
}