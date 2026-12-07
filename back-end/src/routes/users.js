import { Router } from "express";
import { store } from "../data/store.js";
import { requireMockUser } from "../middleware/mockIdentity.js";
import { requireAuth } from "../middleware/requireAuth.js";
import User from "../models/User.js";
import { serializePublicUser } from "../shared/serializers.js";
import { parseInterestFilter, validateProfileFields } from "../shared/validation.js";

import { guestIds } from "../shared/eventFields.js";

const router = Router();

function invalidInput(res, message) {
  return res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
}

function userNotFound(res) {
  return res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found." } });
}

function usernameConflict(res) {
  return res.status(409).json({
    error: { code: "DUPLICATE_USERNAME", message: "That username is already taken." },
  });
}

// Usernames are unique without regard to letter case, the same rule
// the database index enforces. The lookup runs with a case insensitive
// collation so the route answers with the shared 409 response instead
// of failing on the index.
async function usernameTaken(res, username, ownId) {
  const existing = await User.findOne({ username }).collation({ locale: "en", strength: 2 });
  if (!existing || existing.id === ownId) return false;
  usernameConflict(res);
  return true;
}

// Reads the profile fields a request may set through the shared
// validator (#174). Returns an object with the fields to save, or
// null after sending a 400 response. Setup requires a username,
// editing does not.
function readProfileFields(req, res, { usernameRequired }) {
  const { fields, message } = validateProfileFields(req.body, { usernameRequired });
  if (message) {
    invalidInput(res, message);
    return null;
  }
  return fields;
}

router.get("/me", requireAuth, (req, res) => {
  res.json(req.currentUser);
});

// Treats search text as literal text when it becomes a database
// pattern, so characters with a pattern meaning match themselves.
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Discover people (#99), with search and interest filtering (#100).
// Only complete profiles can be discovered, and a signed in user
// never sees their own profile in the list. The search text matches
// part of a name or username without worrying about capital letters,
// and no match simply returns an empty list. The filters are built
// as one MongoDB query through the User model (#172), with the same
// meaning the in-memory filters had. The query parameters are
// checked by the shared validators before the query is built (#174).
router.get("/", async (req, res) => {
  const { search, interest } = req.query;
  if (search !== undefined && typeof search !== "string") {
    return invalidInput(res, "Search must be text.");
  }
  const selected = parseInterestFilter(interest);
  if (!selected) {
    return invalidInput(res, "Please choose interests from the shared list.");
  }
  const filter = { profileComplete: true };
  const currentUserId = req.get("Mock-User-Id");
  if (currentUserId) filter._id = { $ne: currentUserId };
  const text = typeof search === "string" ? search.trim() : "";
  if (text) {
    const pattern = escapeRegExp(text);
    filter.$or = [
      { name: { $regex: pattern, $options: "i" } },
      { username: { $regex: pattern, $options: "i" } },
    ];
  }
  if (selected.length > 0) filter.interests = { $all: selected };
  const people = await User.find(filter);
  return res.json(people.map((user) => serializePublicUser(user.toJSON())));
});

// The profile statistics count connections and events. Those records
// still live in the in-memory store until their own integration tasks
// move them to MongoDB, so the counts keep reading the store for now.
function profileStats(userId) {
  const connections = new Set();
  for (const request of store.connectionRequests) {
    if (request.status !== "accepted") continue;
    if (request.senderId === userId) connections.add(request.recipientId);
    else if (request.recipientId === userId) connections.add(request.senderId);
  }

  const activeEvents = store.events.filter((event) => event.status === "active");
  return {
    connections: connections.size,
    hosted: activeEvents.filter((event) => event.organizerId === userId).length,
    attended: activeEvents.filter((event) => guestIds(event).includes(userId)).length,
  };
}

// Profile retrieval (#98), shared with person details (#99). The user
// record comes from MongoDB through the User model (#171).
router.get("/:userId", async (req, res) => {
  const user = await User.findById(req.params.userId);
  if (!user) return userNotFound(res);
  const profile = serializePublicUser(user);
  if (user.profileComplete) profile.stats = profileStats(user.id);
  return res.json(profile);
});

// Update a profile (#98). The acting user comes from the header, so a
// profile can only be updated by its owner.
router.patch("/:userId", requireMockUser, async (req, res) => {
  const user = await User.findById(req.params.userId);
  if (!user) return userNotFound(res);
  if (user.id !== req.currentUser.id) {
    return res.status(403).json({
      error: { code: "FORBIDDEN", message: "You can only update your own profile." },
    });
  }
  const fields = readProfileFields(req, res, { usernameRequired: false });
  if (!fields) return undefined;
  if (fields.username && (await usernameTaken(res, fields.username, user.id))) return undefined;
  Object.assign(user, fields);
  await user.save();
  return res.json(serializePublicUser(user));
});

// Profile setup (#98) updates the record registration created, so it is
// defined here with the other user routes and mounted at /api/profiles.
const profilesRouter = Router();

profilesRouter.post("/", requireAuth, async (req, res) => {
  const user = await User.findById(req.currentUser.id);
  if (!user) return userNotFound(res);
  const fields = readProfileFields(req, res, { usernameRequired: true });
  if (!fields) return undefined;
  if (fields.username && (await usernameTaken(res, fields.username, user.id))) return undefined;
  Object.assign(user, fields);
  user.profileComplete = true;
  try {
    // Hydrated defaults must not overwrite fields omitted from the request.
    await user.save({ pathsToSave: [...Object.keys(fields), "profileComplete"] });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.username === 1) return usernameConflict(res);
    throw error;
  }
  return res.json(serializePublicUser(user));
});

export default router;
export { profilesRouter };
