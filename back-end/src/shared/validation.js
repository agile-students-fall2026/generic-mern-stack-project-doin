import { normalizeProfileImage } from "./profileImage.js";

export function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

export function isValidEmail(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidRegistrationPassword(password) {
  return typeof password === "string"
    && password.length >= 8
    && /[A-Z]/.test(password)
    && /[0-9]/.test(password)
    && /[^A-Za-z0-9]/.test(password);
}

// The canonical interest list from the shared architecture (#91 and
// section 4 of docs/database-architecture.md). Validation reads the
// list from here instead of the legacy in-memory store, so it keeps
// working as the store goes away (#174). The User model uses the same
// list as its schema enum.
export const interestValues = [
  "Coffee",
  "Running",
  "Art",
  "Movies",
  "Food",
  "Music",
  "Study",
  "Games",
  "Sports",
  "Hiking",
];

const interestAliases = new Map([
  ["arts", "art"],
  ["gaming", "games"],
]);

export function normalizeInterests(interests) {
  if (!Array.isArray(interests)) return null;

  const catalog = new Map(interestValues.map((name) => [name.toLowerCase(), name]));
  const normalized = new Set();
  for (const value of interests) {
    if (typeof value !== "string") return null;

    const key = value.trim().toLowerCase();
    const interest = catalog.get(interestAliases.get(key) ?? key);
    if (!interest) return null;
    normalized.add(interest);
  }

  return [...normalized];
}

// Reads the interest filter from the discovery query string. The
// filter may be given once, repeated, or separated by commas, and a
// person must have every selected interest to match. Returns the
// canonical list of selected interests, an empty list when no filter
// was given, or null when any value is not on the shared list.
export function parseInterestFilter(query) {
  if (query === undefined) return [];
  const values = Array.isArray(query) ? query : [query];
  const parts = [];
  for (const value of values) {
    if (typeof value !== "string") return null;
    for (const part of value.split(",")) {
      if (part.trim()) parts.push(part);
    }
  }
  return normalizeInterests(parts);
}

// Reads the profile fields a request may set. Only the fields listed
// here are read, so a request cannot change credentials, the account
// identity, or any other protected field. Setup requires a username,
// editing does not. Returns an object with the fields to save, or an
// object with a message saying why the request is invalid.
export function validateProfileFields(body, { usernameRequired }) {
  const input = body ?? {};
  if (typeof input !== "object" || Array.isArray(input)) {
    return { message: "Please send the profile fields as an object." };
  }
  const { username, name, bio, location, imageUrl, interests } = input;
  const fields = {};

  if (username !== undefined || usernameRequired) {
    const cleaned = typeof username === "string" ? username.trim() : "";
    if (!cleaned) return { message: "Please choose a username." };
    fields.username = cleaned;
  }
  if (name !== undefined) {
    const cleaned = typeof name === "string" ? name.trim() : "";
    if (!cleaned) return { message: "Please enter your full name." };
    fields.name = cleaned;
  }
  if (bio !== undefined) {
    if (typeof bio !== "string") return { message: "Profile fields must be text." };
    fields.bio = bio.trim();
  }
  if (location !== undefined) {
    if (typeof location !== "string") return { message: "Profile fields must be text." };
    fields.location = location.trim();
  }
  if (imageUrl !== undefined) {
    if (typeof imageUrl !== "string") return { message: "Profile fields must be text." };
    const image = normalizeProfileImage(imageUrl);
    if (image === null) {
      return { message: "Choose a valid profile image or use an HTTP(S) or local image URL." };
    }
    fields.imageUrl = image;
  }
  if (interests !== undefined) {
    const cleaned = normalizeInterests(interests);
    if (!cleaned) return { message: "Please choose interests from the shared list." };
    fields.interests = cleaned;
  }
  return { fields };
}
