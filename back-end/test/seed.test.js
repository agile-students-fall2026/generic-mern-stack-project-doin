import { expect } from "chai";
import {
  seedCollection,
  seedDevelopmentDatabase,
} from "../scripts/seed.js";

describe("[Maurice] Development Seeding", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = "development";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("uses upsert without overwriting existing documents", async () => {
    const calls = [];

    const Model = {
      updateOne: async (...args) => calls.push(args),
    };

    await seedCollection(Model, [
      { _id: "user-test", name: "Test User" },
    ]);

    expect(calls).to.deep.equal([
      [
        { _id: "user-test" },
        { $setOnInsert: { name: "Test User" } },
        { upsert: true, runValidators: true },
      ],
    ]);
  });

  it("does not perform writes for empty fixtures", async () => {
    const Model = {
      updateOne: async () => {
        throw new Error("Unexpected database write");
      },
    };

    await seedCollection(Model, []);
  });

  it("seeds users before events and connection requests", async () => {
    const calls = [];

    const createModel = (name) => ({
      updateOne: async () => calls.push(name),
    });

    await seedDevelopmentDatabase({
      User: createModel("User"),
      Event: createModel("Event"),
      ConnectionRequest: createModel("ConnectionRequest"),
    });

    expect(calls).to.include("User");
    expect(calls).to.include("Event");

    expect(calls.lastIndexOf("User"))
      .to.be.lessThan(calls.indexOf("Event"));

    if (calls.includes("ConnectionRequest")) {
      expect(calls.lastIndexOf("Event"))
        .to.be.lessThan(calls.indexOf("ConnectionRequest"));
    }
  });

  it("rejects seeding outside development mode", async () => {
    process.env.NODE_ENV = "production";

    try {
      await seedDevelopmentDatabase({});
    } catch (error) {
      expect(error.message).to.equal(
        "Development seeding requires NODE_ENV=development"
      );
      return;
    }

    expect.fail("Expected development seeding to be rejected");
  });
});