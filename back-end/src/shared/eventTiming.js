export const DEFAULT_EVENT_ZONE = "America/New_York";

export function eventTimestamp(date, time, timezone = DEFAULT_EVENT_ZONE) {
  const localTime = Date.parse(`${date}T${time}:00Z`);

  if (!Number.isFinite(localTime)) return NaN;

  let formatter;
  try {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" });
  } catch (error) {
    if (error instanceof RangeError) return NaN;
    throw error;
  }

  function getOffset(timestamp) {
    const offset = formatter.formatToParts(new Date(timestamp))
      .find((part) => part.type === "timeZoneName").value;

    if (offset === "GMT") return 0;

    const sign = offset[3] === "-" ? -1 : 1;
    const [hours, minutes] = offset.slice(4).split(":").map(Number);

    return sign * (hours * 60 + minutes) * 60000;
  }

  const offsets = new Set([
    getOffset(localTime - 86400000),
    getOffset(localTime),
    getOffset(localTime + 86400000),
  ]);

  const candidates = [...offsets].map(
    (offset) => localTime - offset
  );

  const valid = candidates.filter(
    (timestamp) => timestamp + getOffset(timestamp) === localTime
  );

  return valid.length > 0
    ? Math.min(...valid)
    : Math.max(...candidates);
}

export function eventEndTimestamp(event) {
  return eventTimestamp(event.date, event.endTime, event.timezone ?? DEFAULT_EVENT_ZONE);
}

export function hasEventEnded(event, now = Date.now()) {
  return !(eventEndTimestamp(event) > now);
}
