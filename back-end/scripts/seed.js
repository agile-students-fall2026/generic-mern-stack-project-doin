import {getUserFixtures, getEventFixtures,getConnectionRequestFixtures,} from "../src/data/databaseFixtures.js";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";

import { loadConfig } from "../src/config.js";

import {connectDatabase, disconnectDatabase, } from "../src/db/connection.js";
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
    const candidate = new Model(document);

    await candidate.validate();

    const { _id, ...fields } = candidate.toObject();

    await Model.updateOne(
      { _id },
      { $setOnInsert: fields },
      {
        upsert: true,
        runValidators: false,
        setDefaultsOnInsert: false,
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
export async function runDevelopmentSeed() {
  const config = loadConfig();

  if (config.nodeEnv !== "development") {
    throw new Error(
      "Development seeding requires NODE_ENV=development"
    );
  }

  const match =
    /^mongodb(?:\+srv)?:\/\/[^/?#\s]+\/([a-zA-Z0-9_-]+)(?:\?[^#\s]*)?$/
      .exec(config.mongoUri);

  assertSafeDevelopmentDatabase(match?.[1]);

  if (mongoose.connection.readyState !== 0) {
    throw new Error("An existing database connection is active");
  }

  const { default: User } =
    await import("../src/models/User.js");

  const { default: Event } =
    await import("../src/models/Event.js");

  const { default: ConnectionRequest } =
    await import("../src/models/ConnectionRequest.js");

  try {
    const connection = await connectDatabase(config.mongoUri);

    assertSafeDevelopmentDatabase(connection.name);

    await seedDevelopmentDatabase({
      User,
      Event,
      ConnectionRequest,
    });
  } finally {
    await disconnectDatabase();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runDevelopmentSeed()
    .then(() => {
      console.log("Development database seeding completed.");
    })
    .catch(() => {
      console.error(
        "Development seeding failed. Check configuration, models, and database access."
      );

      process.exitCode = 1;
    });
}