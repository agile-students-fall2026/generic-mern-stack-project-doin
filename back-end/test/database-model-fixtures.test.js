
import { expect } from "chai";

import User from "../src/models/User.js";
import Event from "../src/models/Event.js";
import ConnectionRequest from "../src/models/ConnectionRequest.js";

import {
  getUserFixtures,
  getEventFixtures,
  getConnectionRequestFixtures,
} from "../src/data/databaseFixtures.js";

describe("[Maurice] Database Model Fixtures", () => {
  it("validates all canonical user fixtures", async () => {
    for (const fixture of getUserFixtures()) {
      const user = new User(fixture);

      await user.validate();
    }
  });

  it("preserves unique user IDs", () => {
    const fixtures = getUserFixtures();
    const ids = fixtures.map(user => user._id);

    expect(new Set(ids).size).to.equal(ids.length);
  });

  it("preserves unique user emails", () => {
    const fixtures = getUserFixtures();
    const emails = fixtures.map(user => user.email);

    expect(new Set(emails).size).to.equal(emails.length);
  });

  it("does not include credentials in canonical seed users", () => {
    for (const fixture of getUserFixtures()) {
      expect(fixture).not.to.have.property("credentials");
    }
  });

  it("validates all canonical event fixtures", async () => {
    const fixtures = getEventFixtures();

    expect(fixtures).not.to.be.empty;

    for (const fixture of fixtures) {
      const event = new Event(fixture);

      await event.validate();
    }
  });

  it("preserves unique event IDs", () => {
    const ids = getEventFixtures().map(event => event._id);

    expect(new Set(ids).size).to.equal(ids.length);
  });

  it("ensures event organizers reference existing users", () => {
    const userIds = new Set(
      getUserFixtures().map(user => user._id)
    );

    for (const event of getEventFixtures()) {
      expect(userIds.has(event.organizerId)).to.equal(true);
    }
  });

  it("ensures event attendees reference existing users", () => {
    const userIds = new Set(
      getUserFixtures().map(user => user._id)
    );

    for (const event of getEventFixtures()) {
      for (const attendeeId of event.attendeeIds) {
        expect(userIds.has(attendeeId)).to.equal(true);
      }
    }
  });

  it("does not include organizers in event attendee lists", () => {
    for (const event of getEventFixtures()) {
      expect(event.attendeeIds).not.to.include(event.organizerId);
    }
  });

  it("ensures event attendance does not exceed capacity", () => {
    for (const event of getEventFixtures()) {
      expect(event.attendeeIds.length)
        .to.be.at.most(event.capacity);
    }
  });

  it("validates canonical connection request fixtures", async () => {
    for (const fixture of getConnectionRequestFixtures()) {
      const request = new ConnectionRequest(fixture);

      await request.validate();
    }
  });

  it("ensures connection requests reference existing users", () => {
    const userIds = new Set(
      getUserFixtures().map(user => user._id)
    );

    for (const request of getConnectionRequestFixtures()) {
      expect(userIds.has(request.senderId)).to.equal(true);
      expect(userIds.has(request.recipientId)).to.equal(true);
    }
  });

  it("generates a canonical pair key for connection requests", async () => {
    const [sender, recipient] = getUserFixtures();

    const request = new ConnectionRequest({
      senderId: sender._id,
      recipientId: recipient._id,
      status: "pending",
    });

    await request.validate();

    const expectedPairKey = [
      sender._id,
      recipient._id,
    ].sort().join(":");

    expect(request.pairKey).to.equal(expectedPairKey);
  });
});
