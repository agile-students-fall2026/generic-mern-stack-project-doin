import Event from "../../src/models/Event.js";
import { DEFAULT_EVENT_ZONE } from "../../src/shared/eventTiming.js";

// Stubs the Event model entry points with in-memory documents,
// the same pattern the other MongoDB tests use, so the suite
// needs no running database. The find stub applies the filter
// the route builds, the way the database would.
export function mockEventDatabase() {
  const originalFind = Event.find;
  const originalFindById = Event.findById;
  const originalFindOneAndUpdate = Event.findOneAndUpdate;
  const originalSave = Event.prototype.save;

  let documents = [];
  let writeCalls = 0;

  function matchesValue(value, condition) {
    if (condition && typeof condition === "object" && "$regex" in condition) {
      const pattern = new RegExp(condition.$regex, condition.$options ?? "");
      return pattern.test(value ?? "");
    }
    if (condition && typeof condition === "object" && "$ne" in condition) {
      if (Array.isArray(value)) {
        return !value.map(String).includes(String(condition.$ne));
      }
      return String(value) !== String(condition.$ne);
    }
    if (Array.isArray(value)) {
      return value.map(String).includes(String(condition));
    }
    return String(value) === String(condition);
  }

  function matches(event, filter) {
    for (const [field, condition] of Object.entries(filter)) {
      if (field === "$or") {
        if (!condition.some((clause) => matches(event, clause))) return false;
      } else if (field === "$and") {
        if (!condition.every((clause) => matches(event, clause))) return false;
      } else if (field === "$expr") {
        if (condition.$eq) {
          if ((event.timezone ?? DEFAULT_EVENT_ZONE) !== condition.$eq[1].$literal) return false;
        } else if (condition.$lt[0] === "$$NOW") {
          if (!(Date.now() < condition.$lt[1])) return false;
        } else {
          const guests = event.attendeeIds.filter((id) => id !== event.organizerId).length;
          if (!(guests < event.capacity)) return false;
        }
      } else if (!matchesValue(event[field], condition)) {
        return false;
      }
    }
    return true;
  }

  Event.find = async (filter = {}) =>
    documents.filter((event) => matches(event, filter));
  Event.findById = async (id) =>
    documents.find((event) => event.id === id) ?? null;
  // The participation routes update attendance with one atomic
  // call; the stub applies the same filter and set changes to
  // the stored document and returns it, the way the database
  // would. The edit and cancel routes write through the same
  // call with $set updates, which the stub does not apply, so
  // every call is counted and tests can prove a rejected
  // request attempted no write at all.
  Event.findOneAndUpdate = async (filter, update) => {
    writeCalls += 1;
    const event = documents.find((doc) => matches(doc, filter));
    if (!event) return null;
    const added = update.$addToSet?.attendeeIds;
    if (added && !event.attendeeIds.includes(added)) {
      event.attendeeIds.push(added);
    }
    const removed = update.$pull?.attendeeIds;
    if (removed) {
      event.attendeeIds = event.attendeeIds.filter((id) => id !== removed);
    }
    return event;
  };
  Event.prototype.save = async function () {
    if (!documents.includes(this)) documents.push(this);
    return this;
  };

  return {
    // Replaces the stored events with fresh documents built from
    // plain event data, and returns them for direct checks.
    setEvents(events) {
      documents = events.map((event) => {
        const { id, ...fields } = event;
        return new Event({ _id: event._id ?? id, ...fields });
      });
      return documents;
    },
    get events() {
      return documents;
    },
    get writeCalls() {
      return writeCalls;
    },
    restore() {
      Event.find = originalFind;
      Event.findById = originalFindById;
      Event.findOneAndUpdate = originalFindOneAndUpdate;
      Event.prototype.save = originalSave;
    },
  };
}
