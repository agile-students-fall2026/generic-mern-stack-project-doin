import { expect } from "chai";
import { seeds } from "../src/data/seeds.js";
import {
  toDatabaseDocument,
  getUserFixtures,
  getEventFixtures,
  getConnectionRequestFixtures,
} from "./helpers/fixtures.js";

describe("[Maurice] Database Fixtures", () => {
  it("converts id to _id", () => {
    const document = toDatabaseDocument({
      id: "user-test",
      name: "Test User",
    });

    expect(document).to.deep.equal({
      _id: "user-test",
      name: "Test User",
    });
  });

  it("preserves existing user IDs", () => {
    const users = getUserFixtures();

    expect(users.map(user => user._id)).to.deep.equal(
      seeds.users.map(user => user.id)
    );
  });

  it("returns independent copies of fixtures", () => {
    const users = getUserFixtures();

    users[0].name = "Modified User";

    expect(getUserFixtures()[0].name).to.equal(
      seeds.users[0].name
    );
  });

  it("does not modify original nested seed data", () => {
    const users = getUserFixtures();
    const originalInterests = [...seeds.users[0].interests];

    users[0].interests.push("Test Interest");

    expect(seeds.users[0].interests).to.deep.equal(
      originalInterests
    );
  });

  it("preserves event organizer references", () => {
    const userIds = getUserFixtures().map(user => user._id);

    for (const event of getEventFixtures()) {
      expect(userIds).to.include(event.organizerId);
    }
  });

  it("preserves connection request fixtures", () => {
    expect(getConnectionRequestFixtures()).to.deep.equal(
      seeds.connectionRequests.map(toDatabaseDocument)
    );
  });
});