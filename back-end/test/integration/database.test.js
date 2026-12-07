import { expect } from "chai";
import {
  connectTestDatabase,
  clearTestDatabase,
  disconnectTestDatabase,
  assertTestConnection,
  getTestDatabaseConfig
} from "../helpers/database.js";

describe("[Maurice] Database Integration", function () {
  this.timeout(30000);

  let connection;
  let TestModel;

  before(async () => {
    connection = await connectTestDatabase();

    const { default: mongoose } = await import("mongoose");

    const schema = new mongoose.Schema({
      _id: String,
      name: {
        type: String,
        required: true,
        unique: true,
      },
    });

    TestModel = connection.model(
      "InfrastructureTest",
      schema
    );

    await TestModel.init();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  after(async () => {
    try {
      if (connection?.readyState === 1) {
        await clearTestDatabase();
      }
    } finally {
      await disconnectTestDatabase();
    }
  });

  it("connects to the configured test database", () => {
    expect(connection.readyState).to.equal(1);

    expect(connection.name).to.equal(
      getTestDatabaseConfig().databaseName
    );
  });

  it("inserts and retrieves documents", async () => {
    await TestModel.create({
      _id: "test-1",
      name: "Test Document",
    });

    const document = await TestModel.findById("test-1");

    expect(document.name).to.equal("Test Document");
  });

  it("clears test documents", async () => {
    await TestModel.create({
      _id: "test-1",
      name: "Test Document",
    });

    await clearTestDatabase();

    expect(await TestModel.countDocuments()).to.equal(0);
  });

  it("preserves indexes during cleanup", async () => {
    const before = await TestModel.collection.indexes();

    await clearTestDatabase();

    const after = await TestModel.collection.indexes();

    expect(after).to.deep.equal(before);
  });

  it("rejects unverified database connections", () => {
    expect(() => assertTestConnection({}))
      .to.throw("No verified test database connection");
  });
});