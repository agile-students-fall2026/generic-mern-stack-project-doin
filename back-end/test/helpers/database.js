let activeTestConnection = null;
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

  return { uri, databaseName };
}



export async function connectTestDatabase() {
  const { uri, databaseName } = getTestDatabaseConfig();

  const { default: mongoose } = await import("mongoose");

  if (mongoose.connection.readyState !== 0) {
    throw new Error("An existing database connection is active");
  }

  await mongoose.connect(uri, {
    dbName: databaseName,
  });

  try {
    assertSafeTestDatabase(mongoose.connection.name);

    if (mongoose.connection.name !== databaseName) {
      throw new Error("Connected to an unexpected database");
    }
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }

    activeTestConnection = mongoose.connection;

    return activeTestConnection;
}
export async function clearTestDatabase() {
  const { default: mongoose } = await import("mongoose");
  const { databaseName } = getTestDatabaseConfig();
  const connection = mongoose.connection;
  if (!activeTestConnection || connection !== activeTestConnection) {
  throw new Error("Connection was not established by the test helper");
    }

  if (connection.readyState !== 1) {
    throw new Error("Test database is not connected");
  }

  assertSafeTestDatabase(connection.name);

  if (connection.name !== databaseName) {
    throw new Error("Cannot clear an unexpected database");
  }

  for (const collection of Object.values(connection.collections)) {
    await collection.deleteMany({});
  }
}
export async function disconnectTestDatabase() {
  const { default: mongoose } = await import("mongoose");

  if (mongoose.connection.readyState === 0) {
    return;
  }

  assertSafeTestDatabase(mongoose.connection.name);

  await mongoose.disconnect();
  activeTestConnection = null;
}
export function assertTestConnection(connection) {
  const { databaseName } = getTestDatabaseConfig();

  if (
    !activeTestConnection ||
    connection !== activeTestConnection ||
    connection.readyState !== 1
  ) {
    throw new Error("No verified test database connection");
  }

  assertSafeTestDatabase(connection.name);

  if (connection.name !== databaseName) {
    throw new Error("Unexpected test database");
  }
}
