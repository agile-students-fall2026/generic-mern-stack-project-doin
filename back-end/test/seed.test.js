
import { expect } from "chai";
import {
  seedCollection,
  seedDevelopmentDatabase,
  assertSafeDevelopmentDatabase,
  assertNoUserSeedCollisions,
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
      Object.assign(this, document);
      this.document = document;
    }

    async validate() {}

    toObject() {
      return this.document;
    }

    static async init() {}

    static findById() {
      return {
        select: async () => null,
      };
    }

    static findOne() {
      return {
        then(resolve, reject) {
          return Promise.resolve(null).then(resolve, reject);
        },

        collation: async () => null,
      };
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


describe("[Maurice] Seed Account Collisions", () => {
  const fixture = {
    _id: "user-alex",
    name: "Alex Morgan",
    email: "alex@example.com",
    username: "alex",
  };

  function createMockUser(accounts = []) {
    return class User {
      constructor(document) {
        Object.assign(this, document);
        this.email = this.email.trim().toLowerCase();
      }

      async validate() {}

      static findById(id) {
        return {
          select: async () =>
            accounts.find(account => account._id === id)
              ?? null,
        };
      }

      static findOne(filter) {
        const match = accounts.find(account => {
          if (filter.email) {
            return account.email === filter.email;
          }

          if (filter.username) {
            return account.username?.toLowerCase() ===
              filter.username.toLowerCase();
          }

          return false;
        }) ?? null;

        return {
          then(resolve, reject) {
            return Promise.resolve(match)
              .then(resolve, reject);
          },

          collation: async () => match,
        };
      }
    };
  }

  async function expectCollision(User, message) {
    try {
      await assertNoUserSeedCollisions(User, [fixture]);
    } catch (error) {
      expect(error.message).to.equal(message);
      return;
    }

    expect.fail("Expected seed collision to be rejected");
  }

  it("accepts a new seed account", async () => {
    await assertNoUserSeedCollisions(
      createMockUser(),
      [fixture]
    );
  });

  it("accepts an existing matching seed account", async () => {
    const User = createMockUser([
      {
        ...fixture,
        name: "Updated Name",
      },
    ]);

    await assertNoUserSeedCollisions(User, [fixture]);
  });

  it("rejects an existing ID with a different email", async () => {
    const User = createMockUser([
      {
        ...fixture,
        email: "different@example.com",
      },
    ]);

    await expectCollision(
      User,
      "Seed user ID conflicts with an existing account"
    );
  });

  it("rejects a registered account using the seed ID", async () => {
    const User = createMockUser([
      {
        ...fixture,
        credentials: {
          salt: "test-salt",
          hash: "test-hash",
        },
      },
    ]);

    await expectCollision(
      User,
      "Seed user ID conflicts with an existing account"
    );
  });

  it("rejects an existing email under a different ID", async () => {
    const User = createMockUser([
      {
        ...fixture,
        _id: "user-existing",
      },
    ]);

    await expectCollision(
      User,
      "Seed user email conflicts with an existing account"
    );
  });

  it("rejects a username owned by another account", async () => {
    const User = createMockUser([
      {
        _id: "user-existing",
        email: "existing@example.com",
        username: "alex",
      },
    ]);

    await expectCollision(
      User,
      "Seed username conflicts with an existing account"
    );
  });

  it("rejects case-insensitive username collisions", async () => {
    const User = createMockUser([
      {
        _id: "user-existing",
        email: "existing@example.com",
        username: "ALEX",
      },
    ]);

    await expectCollision(
      User,
      "Seed username conflicts with an existing account"
    );
  });
});
it("prevents dependent seeding when a user collision occurs", async () => {
  const writes = [];

  const connection = {
    name: "doin_dev",
    readyState: 1,
  };

  class User {
    static db = connection;

    constructor(document) {
      Object.assign(this, document);
    }

    async validate() {}

    static async init() {}

    static findById(id) {
      return {
        select: async () => ({
          _id: id,
          email: "conflicting@example.com",
        }),
      };
    }

    static async updateOne() {
      writes.push("User");
    }
  }

  class Event {
    static db = connection;

    static async updateOne() {
      writes.push("Event");
    }
  }

  class ConnectionRequest {
    static db = connection;

    static async updateOne() {
      writes.push("ConnectionRequest");
    }
  }

  try {
    await seedDevelopmentDatabase({
      User,
      Event,
      ConnectionRequest,
    });
  } catch (error) {
    expect(error.message).to.equal(
      "Seed user ID conflicts with an existing account"
    );

    expect(writes).to.deep.equal([]);

    return;
  }

  expect.fail("Expected seeding to stop after a collision");
});

});
