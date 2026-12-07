import { expect } from "chai";
import {
  assertSafeTestDatabase,
  getTestDatabaseConfig,
  clearTestDatabase,
  assertTestConnection,
  disconnectTestDatabase,
} from "./helpers/database.js";
import { createIntegrationApp } from "./helpers/integrationApp.js";

describe("[Maurice] Database Safety", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    process.env.TEST_MONGODB_URI =
      "mongodb://localhost:27017/doin_test_maurice";
    process.env.MONGODB_URI =
      "mongodb://localhost:27017/doin_dev";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("accepts a valid individual test database", () => {
    expect(() =>
      assertSafeTestDatabase("doin_test_maurice")
    ).not.to.throw();
  });

  it("accepts the standard test database", () => {
    expect(() =>
      assertSafeTestDatabase("doin_test")
    ).not.to.throw();
  });

  it("rejects a development database", () => {
    expect(() =>
      assertSafeTestDatabase("doin_dev")
    ).to.throw("Unsafe database");
  });

  it("rejects a production database", () => {
    expect(() =>
      assertSafeTestDatabase("doin_production")
    ).to.throw("Unsafe database");
  });

  it("rejects a missing database name", () => {
    expect(() =>
      assertSafeTestDatabase(undefined)
    ).to.throw("Unsafe database");
  });

  it("rejects database testing outside test mode", () => {
    process.env.NODE_ENV = "development";

    expect(() =>
      assertSafeTestDatabase("doin_test_maurice")
    ).to.throw("Database testing requires NODE_ENV=test");
  });

  it("rejects missing test database credentials", () => {
    delete process.env.TEST_MONGODB_URI;

    expect(() =>
      getTestDatabaseConfig()
    ).to.throw("TEST_MONGODB_URI is required");
  });

  it("rejects a URI without a database name", () => {
    process.env.TEST_MONGODB_URI =
      "mongodb://localhost:27017";

    expect(() =>
      getTestDatabaseConfig()
    ).to.throw("must explicitly name the test database");
  });

  it("rejects a test URI targeting development data", () => {
    process.env.TEST_MONGODB_URI =
      "mongodb://localhost:27017/doin_dev";

    expect(() =>
      getTestDatabaseConfig()
    ).to.throw("Unsafe database");
  });

  it("rejects identical test and development URIs", () => {
    process.env.MONGODB_URI =
      process.env.TEST_MONGODB_URI;

    expect(() =>
      getTestDatabaseConfig()
    ).to.throw("Test and development database URIs must differ");
  });

  it("returns valid test database configuration", () => {
    expect(getTestDatabaseConfig()).to.deep.equal({
      uri: "mongodb://localhost:27017/doin_test_maurice",
      databaseName: "doin_test_maurice",
    });
  });

  it("extracts the database name from an Atlas URI", () => {
    process.env.TEST_MONGODB_URI =
      "mongodb+srv://test.example.invalid/doin_test?retryWrites=true";

    expect(getTestDatabaseConfig().databaseName)
      .to.equal("doin_test");
  });
  it("rejects cleanup without a verified connection", async () => {
  process.env.NODE_ENV = "test";
  process.env.TEST_MONGODB_URI =
    "mongodb://localhost:27017/doin_test_maurice";

  try {
    await clearTestDatabase();
  } catch (error) {
    expect(error.message).to.equal(
      "No verified test database connection"
    );
    return;
  }

  expect.fail("Expected unverified cleanup to be rejected");
  });

it("rejects an unverified connection object", () => {
  process.env.NODE_ENV = "test";
  process.env.TEST_MONGODB_URI =
    "mongodb://localhost:27017/doin_test_maurice";

  const connection = {
    name: "doin_test_maurice",
    readyState: 1,
  };

  expect(() => assertTestConnection(connection))
    .to.throw("No verified test database connection");
  });

it("allows safe disconnection when no test connection exists", async () => {
  await disconnectTestDatabase();
  });
it("rejects different URIs targeting the same test database", () => {
  process.env.MONGODB_URI =
    "mongodb://localhost:27017/doin_test_maurice?retryWrites=true";

  expect(() => getTestDatabaseConfig())
    .to.throw("Development URI must not target a test database");
});

it("rejects development URIs targeting another test database", () => {
  process.env.MONGODB_URI =
    "mongodb://localhost:27017/doin_test_alpartun";

  expect(() => getTestDatabaseConfig())
    .to.throw("Development URI must not target a test database");
});

it("rejects integration app creation without a verified connection", () => {
  expect(() => createIntegrationApp())
    .to.throw("No verified test database connection");
});
});