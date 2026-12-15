import assert from "node:assert/strict";
import { test } from "node:test";
import {
  eventTimestamp, formatEventDate,
  formatEventTime,
  formatEventTimeRange,
  formatEventTimeZone,
  hasEventEnded
} from "../src/eventFormat.js";
import { isEventDate, parseEventTime } from "../src/eventFormValues.js";

test("events close at the end instant in their stored time zone", () => {
  const event = { date: "2026-07-02", endTime: "10:30", timezone: "Asia/Kathmandu" };
  const boundary = Date.parse("2026-07-02T04:45:00Z");
  assert.equal(hasEventEnded(event, boundary - 1), false);
  assert.equal(hasEventEnded(event, boundary), true);
  assert.equal(hasEventEnded(event, boundary + 1), true);
  assert.equal(hasEventEnded({ ...event, timezone: "America/New_York" }, boundary), false);
});

test("schedule fields accept calendar dates and normalize arbitrary minutes without converting zones", () => {
  assert.equal(isEventDate("2024-02-29"), true);
  for (const date of ["0000-01-01", "2026-02-29", "2026-04-31", "2026-1-01", ""]) {
    assert.equal(isEventDate(date), false);
  }
  for (const [entered, expected] of [
    ["12:00 AM", "00:00"], ["12:59 PM", "12:59"], [" 1:07pm ", "13:07"],
    ["9:37 AM", "09:37"], ["23:51", "23:51"],
  ]) {
    assert.equal(parseEventTime(entered), expected);
  }
  for (const time of ["12:60 AM", "0:05 AM", "13:11 PM", "24:00", "1:2", ""]) {
    assert.equal(parseEventTime(time), "");
  }
});

test("event dates preserve the stored day in different viewer time zones", () => {
  const previousZone = process.env.TZ;
  try {
    for (const zone of ["America/Los_Angeles", "Pacific/Kiritimati"]) {
      process.env.TZ = zone;
      assert.equal(formatEventDate("2026-11-28", { includeYear: false }), "Sat, Nov 28");
      assert.equal(formatEventDate("2024-02-29", { includeYear: true }), "Thu, Feb 29, 2024");
      assert.equal(formatEventDate("2026-01-01", { includeYear: false }), "Thu, Jan 1");
    }
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
});

test("future years are included automatically", () => {
  const nextYear = new Date().getFullYear() + 1;
  assert.match(formatEventDate(nextYear + "-01-02"), new RegExp(String(nextYear) + "$"));
});

test("impossible and missing dates produce no display value", () => {
  for (const input of ["2026-02-29", "2026-04-31", "2026-00-01", "2026-01-00", "2026-1-1", "", null, 123]) {
    assert.equal(formatEventDate(input), "");
  }
});

test("midnight, noon, and other wall-clock times format without zone conversion", () => {
  for (const [stored, expected] of [
    ["00:00", "12:00 AM"],
    ["00:30", "12:30 AM"],
    ["09:05", "9:05 AM"],
    ["12:00", "12:00 PM"],
    ["15:00", "3:00 PM"],
    ["23:59", "11:59 PM"],
  ]) {
    assert.equal(formatEventTime(stored), expected);
  }
  assert.equal(formatEventTimeRange("15:00", "17:00"), "3:00 PM – 5:00 PM");
  assert.equal(formatEventTimeRange("00:00", "12:00"), "12:00 AM – 12:00 PM");
  assert.equal(formatEventTimeRange("15:00", "17:00", { compact: true }), "3–5 PM");
  assert.equal(formatEventTimeRange("10:30", "12:00", { compact: true }), "10:30 AM–12 PM");
  assert.equal(formatEventTimeRange("09:00", undefined, { compact: true }), "9 AM");
});

test("invalid or incomplete time and zone values degrade safely", () => {
  for (const input of ["24:00", "08:60", "9:00", "", null, 1200]) {
    assert.equal(formatEventTime(input), "");
  }
  assert.equal(formatEventTimeRange("09:00"), "9:00 AM");
  assert.equal(formatEventTimeRange(undefined, "17:00"), "");
  assert.equal(formatEventTimeZone("America/New_York"), "ET");
  assert.equal(formatEventTimeZone("America/New_York", { long: true }), "Eastern Time");
  assert.equal(formatEventTimeZone("America/Los_Angeles"), "PT");
  assert.equal(formatEventTimeZone("Not/AZone"), "");
  assert.equal(formatEventTimeZone(null), "");
});

test("sorts events across different timezones chronologically", () => {
  const losAngeles = eventTimestamp(
    "2026-12-15", "09:00", "America/Los_Angeles"
  );

  const dubai = eventTimestamp(
    "2026-12-15", "12:00", "Asia/Dubai"
  );

  assert.ok(dubai < losAngeles);
});

test("handles the repeated daylight saving hour consistently", () => {
  const end = eventTimestamp(
    "2026-11-01", "01:30", "America/New_York"
  );

  assert.equal(end, Date.parse("2026-11-01T05:30:00Z"));
  assert.ok(end < Date.parse("2026-11-01T05:45:00Z"));
  assert.ok(end < Date.parse("2026-11-01T06:15:00Z"));
});

test("classifies completed events using an absolute end time", () => {
  const end = eventTimestamp(
    "2026-12-15", "12:00", "America/New_York"
  );

  assert.equal(end <= Date.parse("2026-12-15T16:59:00Z"), false);
  assert.equal(end <= Date.parse("2026-12-15T17:00:00Z"), true);
});
