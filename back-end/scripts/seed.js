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
export async function assertNoUserSeedCollisions(
  User,
  documents
) {
  for (const document of documents) {
    const candidate = new User(document);

    await candidate.validate();

    const existingById = await User
      .findById(candidate._id)
      .select("+email +credentials");

    if (
      existingById &&
      (
        existingById.email !== candidate.email ||
        existingById.credentials
      )
    ) {
      throw new Error(
        "Seed user ID conflicts with an existing account"
      );
    }

    const existingByEmail = await User.findOne({
      email: candidate.email,
    });

    if (
      existingByEmail &&
      existingByEmail._id !== candidate._id
    ) {
      throw new Error(
        "Seed user email conflicts with an existing account"
      );
    }

    if (candidate.username) {
      const existingByUsername = await User
        .findOne({
          username: candidate.username,
        })
        .collation({
          locale: "en",
          strength: 2,
        });

      if (
        existingByUsername &&
        existingByUsername._id !== candidate._id
      ) {
        throw new Error(
          "Seed username conflicts with an existing account"
        );
      }
    }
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
  const userFixtures = getUserFixtures();

await User.init();

await assertNoUserSeedCollisions(
  User,
  userFixtures
);

await seedCollection(User, userFixtures);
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