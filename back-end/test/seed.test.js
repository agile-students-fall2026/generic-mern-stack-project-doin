
import { expect } from "chai";
import {
  seedCollection,
  seedDevelopmentDatabase,
  assertSafeDevelopmentDatabase,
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

    class Model {
      constructor(document) {
        this.document = document;
      }

      async validate() {}

      toObject() {
        return this.document;
      }

      static async updateOne(...args) {
        calls.push(args);
      }
    }

    await seedCollection(Model, [
      { _id: "user-test", name: "Test User" },
    ]);

    expect(calls).to.deep.equal([
      [
        { _id: "user-test" },
        { $setOnInsert: { name: "Test User" } },
        {
          upsert: true,
          runValidators: false,
          setDefaultsOnInsert: false,
        },
      ],
    ]);
  });

  it("validates documents before writing", async () => {
    const calls = [];

    class Model {
      constructor(document) {
        this.document = document;
      }

      async validate() {
        calls.push("validate");
      }

      toObject() {
        return this.document;
      }

      static async updateOne() {
        calls.push("write");
      }
    }

    await seedCollection(Model, [
      { _id: "user-test", name: "Test User" },
    ]);

    expect(calls).to.deep.equal(["validate", "write"]);
  });

  it("does not write invalid documents", async () => {
    let writes = 0;

    class Model {
      async validate() {
        throw new Error("Invalid fixture");
      }

      static async updateOne() {
        writes++;
      }
    }

    try {
      await seedCollection(Model, [{ _id: "invalid" }]);
    } catch (error) {
      expect(error.message).to.equal("Invalid fixture");
      expect(writes).to.equal(0);
      return;
    }

    expect.fail("Expected validation to fail");
  });

  it("accepts the development database", () => {
    expect(() =>
      assertSafeDevelopmentDatabase("doin_dev")
    ).not.to.throw();
  });

  it("rejects a production database", () => {
    expect(() =>
      assertSafeDevelopmentDatabase("doin_production")
    ).to.throw("Development seeding requires the doin_dev database");
  });

  it("rejects a test database", () => {
    expect(() =>
      assertSafeDevelopmentDatabase("doin_test")
    ).to.throw("Development seeding requires the doin_dev database");
  });

  it("does not perform writes for empty fixtures", async () => {
    class Model {
      static async updateOne() {
        throw new Error("Unexpected database write");
      }
    }

    await seedCollection(Model, []);
  });

  it("seeds users before events and connection requests", async () => {
    const calls = [];

    const connection = {
      name: "doin_dev",
      readyState: 1,
    };

    const createModel = (name) => {
      return class Model {
        static db = connection;

        constructor(document) {
          this.document = document;
        }

        async validate() {}

        toObject() {
          return this.document;
        }

        static async updateOne() {
          calls.push(name);
        }
      };
    };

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
