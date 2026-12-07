import mongoose from "mongoose";
import {connectDatabase,disconnectDatabase,} from "../../src/db/connection.js";



let activeTestConnection = null;
let activeTestClient = null;
let activeTestDatabase = null;
let activeTestUri = null;
export function assertSafeTestDatabase(databaseName) {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Database testing requires NODE_ENV=test");
  }

  if (!/^doin_test(?:_[a-zA-Z0-9_-]+)?$/.test(databaseName ?? "")) {
    throw new Error("Unsafe database: expected a doin_test database");
  }
}

export function getTestDatabaseConfig() {
  const uri = process.env.TEST_MONGODB_URI;

  if (!uri) {
    throw new Error("TEST_MONGODB_URI is required");
  }

  const match = /^mongodb(?:\+srv)?:\/\/[^/?#\s]+\/([a-zA-Z0-9_-]+)(?:\?[^#\s]*)?$/.exec(uri);

  if (!match) {
    throw new Error("TEST_MONGODB_URI must explicitly name the test database");
  }

  const databaseName = match[1];

  assertSafeTestDatabase(databaseName);

if (uri === process.env.MONGODB_URI) {
  throw new Error("Test and development database URIs must differ");
}

if (process.env.MONGODB_URI) {
  const developmentMatch =
    /^mongodb(?:\+srv)?:\/\/[^/?#\s]+\/([^/?#\s]+)(?:\?[^#\s]*)?$/
      .exec(process.env.MONGODB_URI);

  const developmentDatabase = decodeURIComponent(
    developmentMatch?.[1] ?? ""
  ).toLowerCase();

  if (
    /^doin_test(?:_[a-zA-Z0-9_-]+)?$/
      .test(developmentDatabase)
  ) {
    throw new Error(
      "Development URI must not target a test database"
    );
  }
}

return { uri, databaseName };
}


export async function connectTestDatabase() {
  const { uri, databaseName } = getTestDatabaseConfig();

  if (mongoose.connection.readyState !== 0) {
    throw new Error("An existing database connection is active");
  }

  const connection = await connectDatabase(uri);

  try {
    assertSafeTestDatabase(connection.name);

    if (connection.name !== databaseName) {
      throw new Error("Connected to an unexpected database");
    }

    activeTestConnection = connection;
    activeTestClient = connection.getClient();
    activeTestDatabase = connection.db;
    activeTestUri = uri;

    return connection;
  } catch (error) {
    await disconnectDatabase();
    throw error;
  }
}
export async function clearTestDatabase() {
  assertTestConnection(mongoose.connection);

  const database = activeTestDatabase;

  for (const name of Object.keys(mongoose.connection.collections)) {
    assertTestConnection(mongoose.connection);

    await database.collection(name).deleteMany({});
  }
}
export async function disconnectTestDatabase() {
  if (!activeTestConnection) {
    return;
  }

  try {
    if (mongoose.connection.readyState !== 0) {
      assertTestConnection(mongoose.connection);
      await disconnectDatabase();
    }
  } finally {
    activeTestConnection = null;
    activeTestClient = null;
    activeTestDatabase = null;
    activeTestUri = null;
  }
}
export function assertTestConnection(connection) {
  const { uri, databaseName } = getTestDatabaseConfig();

  if (
    !activeTestConnection ||
    connection !== activeTestConnection ||
    connection.readyState !== 1 ||
    connection.getClient() !== activeTestClient ||
    connection.db !== activeTestDatabase ||
    uri !== activeTestUri
  ) {
    throw new Error("No verified test database connection");
  }

  assertSafeTestDatabase(connection.name);

  if (connection.name !== databaseName) {
    throw new Error("Unexpected test database");
  }
}