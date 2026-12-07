
import { expect } from "chai";

import User from "../../src/models/User.js";
import Event from "../../src/models/Event.js";
import ConnectionRequest from "../../src/models/ConnectionRequest.js";

import {
  connectTestDatabase,
  disconnectTestDatabase,
  clearTestDatabase,
} from "../helpers/database.js";

import {
  getUserFixtures,
  getEventFixtures,
} from "../../src/data/databaseFixtures.js";

import { seedCollection } from "../../scripts/seed.js";

describe("[Maurice] Live Database Seeding", function () {
  this.timeout(30000);

  before(async () => {
    await connectTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterEach(async () => {
    await clearTestDatabase();
  });

  after(async () => {
    await disconnectTestDatabase();
  });

  it("persists canonical user fixtures", async () => {
    const fixtures = getUserFixtures();

    await seedCollection(User, fixtures);

    expect(await User.countDocuments())
      .to.equal(fixtures.length);
  });

  it("persists canonical event fixtures", async () => {
    await seedCollection(User, getUserFixtures());

    const fixtures = getEventFixtures();

    await seedCollection(Event, fixtures);

    expect(await Event.countDocuments())
      .to.equal(fixtures.length);
  });

  it("does not duplicate records when seeded twice", async () => {
    const fixtures = getUserFixtures();

    await seedCollection(User, fixtures);
    await seedCollection(User, fixtures);

    expect(await User.countDocuments())
      .to.equal(fixtures.length);
  });

  it("does not overwrite existing records", async () => {
    const fixtures = getUserFixtures();

    await seedCollection(User, fixtures);

    const userId = fixtures[0]._id;

    await User.updateOne(
      { _id: userId },
      { $set: { name: "Updated Name" } }
    );

    await seedCollection(User, fixtures);

    const user = await User.findById(userId);

    expect(user.name).to.equal("Updated Name");
  });

  it("persists connection requests with canonical pair keys", async () => {
    const fixtures = getUserFixtures();

    await seedCollection(User, fixtures);

    const [sender, recipient] = fixtures;

    await seedCollection(ConnectionRequest, [
      {
        _id: "request-seed-test",
        senderId: sender._id,
        recipientId: recipient._id,
        status: "pending",
      },
    ]);

    const request = await ConnectionRequest.findById(
      "request-seed-test"
    );

    expect(request).not.to.equal(null);

    expect(request.pairKey).to.equal(
      [sender._id, recipient._id].sort().join(":")
    );
  });
});
