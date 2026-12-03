import { expect } from "chai";
import {
  assertSafeTestDatabase,
  getTestDatabaseConfig,
} from "./helpers/database.js";

describe("[Maurice] Database Safety", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    process.env.MONGODB_TEST_DB_NAME = "doin_test_maurice";
    process.env.MONGODB_TEST_URI = "mongodb://localhost:27017";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("accepts a valid test database name", () => {
    expect(() =>
      assertSafeTestDatabase("doin_test_maurice")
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
    delete process.env.MONGODB_TEST_URI;

    expect(() =>
      getTestDatabaseConfig()
    ).to.throw("MONGODB_TEST_URI is required");
  });

  it("returns valid test database configuration", () => {
    expect(getTestDatabaseConfig()).to.deep.equal({
      uri: "mongodb://localhost:27017",
      databaseName: "doin_test_maurice",
    });
  });
});