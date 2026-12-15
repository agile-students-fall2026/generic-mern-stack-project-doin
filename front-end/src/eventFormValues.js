import { formatEventDate } from "./eventFormat.js";

export const dateFormatMessage = "Enter a valid date in YYYY-MM-DD format.";
export const timeFormatMessage = "Enter a time such as 9:30 AM or 14:30.";

export function isEventDate(value) {
  return Boolean(value && !value.startsWith("0000") && formatEventDate(value));
}

export function parseEventTime(value) {
  const match = /^(\d{1,2}):([0-5]\d)(?:\s*(AM|PM))?$/i.exec(value.trim());
  if (!match) return "";

  const [, hours, minutes, period] = match;
  const hour = Number(hours);
  if (period ? hour < 1 || hour > 12 : hour > 23) return "";

  const hour24 = period ? hour % 12 + (period.toUpperCase() === "PM" ? 12 : 0) : hour;
  return `${String(hour24).padStart(2, "0")}:${minutes}`;
}
