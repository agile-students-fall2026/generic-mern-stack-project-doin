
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

import { seedCollection,assertNoUserSeedCollisions } from "../../scripts/seed.js";

describe("[Maurice] Live Database Seeding", function () {
  this.timeout(30000);

  before(async () => {
    await connectTestDatabase();
    await User.init();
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

it("rejects an existing account with a conflicting seed email", async () => {
  const [fixture] = getUserFixtures();

  await User.create({
    ...fixture,
    _id: "user-existing-account",
  });

  try {
    await assertNoUserSeedCollisions(User, [fixture]);
  } catch (error) {
    expect(error.message).to.equal(
      "Seed user email conflicts with an existing account"
    );

    expect(await User.countDocuments()).to.equal(1);

    expect(await User.findById(fixture._id))
      .to.equal(null);

    return;
  }

  expect.fail("Expected email collision to be rejected");
});

it("rejects an existing account with a conflicting seed ID", async () => {
  const [fixture] = getUserFixtures();

  await User.create({
    ...fixture,
    email: "existing@example.com",
  });

  try {
    await assertNoUserSeedCollisions(User, [fixture]);
  } catch (error) {
    expect(error.message).to.equal(
      "Seed user ID conflicts with an existing account"
    );

    const existing = await User
      .findById(fixture._id)
      .select("+email");

    expect(existing.email).to.equal(
      "existing@example.com"
    );

    expect(await User.countDocuments()).to.equal(1);

    return;
  }

  expect.fail("Expected ID collision to be rejected");
});

it("allows reseeding matching accounts without overwriting changes", async () => {
  const fixtures = getUserFixtures();

  await assertNoUserSeedCollisions(User, fixtures);
  await seedCollection(User, fixtures);

  await User.updateOne(
    { _id: fixtures[0]._id },
    { $set: { name: "Updated Name" } }
  );

  await assertNoUserSeedCollisions(User, fixtures);
  await seedCollection(User, fixtures);

  const existing = await User.findById(
    fixtures[0]._id
  );

  expect(existing.name).to.equal("Updated Name");

  expect(await User.countDocuments())
    .to.equal(fixtures.length);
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
