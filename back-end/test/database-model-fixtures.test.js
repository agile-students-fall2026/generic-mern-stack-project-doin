import { expect } from "chai";
import User from "../src/models/User.js";
import {
  getUserFixtures,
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
});