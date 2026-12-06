import { expect } from "chai";
import { parseInterestFilter, validateProfileFields } from "../src/shared/validation.js";

describe("[Alp] Shared profile validation", () => {
  describe("validateProfileFields", () => {
    it("accepts a complete profile during setup and trims text fields", () => {
      const result = validateProfileFields(
        {
          username: " alp ",
          name: " Alp Ozbay ",
          bio: " Hello ",
          location: " NYC ",
          imageUrl: "https://images.example.com/avatar.png",
          interests: ["Coffee", "Hiking"],
        },
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({
        fields: {
          username: "alp",
          name: "Alp Ozbay",
          bio: "Hello",
          location: "NYC",
          imageUrl: "https://images.example.com/avatar.png",
          interests: ["Coffee", "Hiking"],
        },
      });
    });

    it("requires a username during setup", () => {
      const result = validateProfileFields(
        { name: "Alp Ozbay" },
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({ message: "Please choose a username." });
    });

    it("does not require a username while editing", () => {
      const result = validateProfileFields(
        { bio: "Updated bio" },
        { usernameRequired: false },
      );

      expect(result).to.deep.equal({ fields: { bio: "Updated bio" } });
    });

    it("still accepts a username while editing when one is sent", () => {
      const result = validateProfileFields(
        { username: "newname" },
        { usernameRequired: false },
      );

      expect(result).to.deep.equal({ fields: { username: "newname" } });
    });

    it("ignores protected fields instead of saving them", () => {
      const result = validateProfileFields(
        {
          username: "alp",
          email: "other@example.com",
          credentials: { salt: "a", hash: "b" },
          id: "someone-else",
          _id: "someone-else",
          profileComplete: true,
        },
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({ fields: { username: "alp" } });
    });

    it("rejects a body that is not an object", () => {
      const result = validateProfileFields(
        ["username"],
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({
        message: "Please send the profile fields as an object.",
      });
    });

    it("rejects an empty name", () => {
      const result = validateProfileFields(
        { username: "alp", name: "   " },
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({ message: "Please enter your full name." });
    });

    it("rejects a non text bio", () => {
      const result = validateProfileFields(
        { username: "alp", bio: 42 },
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({ message: "Profile fields must be text." });
    });

    it("rejects an invalid profile image", () => {
      const result = validateProfileFields(
        { username: "alp", imageUrl: "javascript:alert(1)" },
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({
        message: "Choose a valid profile image or use an HTTP(S) or local image URL.",
      });
    });

    it("normalizes interest aliases and letter case and removes duplicates", () => {
      const result = validateProfileFields(
        { username: "alp", interests: [" Arts ", "GAMING", "coffee", "Art"] },
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({
        fields: { username: "alp", interests: ["Art", "Games", "Coffee"] },
      });
    });

    it("rejects an interest that is not on the shared list", () => {
      const result = validateProfileFields(
        { username: "alp", interests: ["Coffee", "Swimming"] },
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({
        message: "Please choose interests from the shared list.",
      });
    });

    it("rejects interests that are not given as a list", () => {
      const result = validateProfileFields(
        { username: "alp", interests: "Coffee" },
        { usernameRequired: true },
      );

      expect(result).to.deep.equal({
        message: "Please choose interests from the shared list.",
      });
    });
  });

  describe("parseInterestFilter", () => {
    it("returns an empty list when no filter was given", () => {
      expect(parseInterestFilter(undefined)).to.deep.equal([]);
    });

    it("reads a single interest", () => {
      expect(parseInterestFilter("Coffee")).to.deep.equal(["Coffee"]);
    });

    it("reads a comma separated filter", () => {
      expect(parseInterestFilter("Coffee, Hiking")).to.deep.equal(["Coffee", "Hiking"]);
    });

    it("reads a repeated filter given as a list", () => {
      expect(parseInterestFilter(["Coffee", "Hiking"])).to.deep.equal(["Coffee", "Hiking"]);
    });

    it("normalizes aliases and letter case", () => {
      expect(parseInterestFilter("arts, GAMING")).to.deep.equal(["Art", "Games"]);
    });

    it("returns null when a value is not on the shared list", () => {
      expect(parseInterestFilter("Coffee,Swimming")).to.equal(null);
    });

    it("returns null when a value is not text", () => {
      expect(parseInterestFilter(42)).to.equal(null);
    });
  });
});
