import { useRef, useState } from "react";
import { cancelEvent, getEvent } from "./api";

export default function useEventCancellations() {
  const locks = useRef(new Map());
  const [statusById, setStatusById] = useState(() => new Map());

  function setStatus(id, status) {
    if (status) locks.current.set(id, status);
    else locks.current.delete(id);
    setStatusById(new Map(locks.current));
  }

  async function check(id, signal) {
    if (locks.current.get(id) === "sending") {
      throw new Error("Cancellation is still in progress.");
    }
    const event = await getEvent(id, signal);
    if (!signal.aborted) setStatus(id, event.status === "cancelled" ? "cancelled" : null);
    return event;
  }

  async function cancel(id, signal) {
    if (locks.current.has(id)) throw new Error("Check the event's status before canceling.");
    setStatus(id, "sending");
    let event;
    try {
      // Keep the write in flight across navigation so another route cannot race it.
      event = await cancelEvent(id);
    } catch (error) {
      setStatus(id, "unknown");
      if (signal.aborted) throw error;
      return check(id, signal);
    }
    setStatus(id, "cancelled");
    return event;
  }

  return { statusById, cancel, check };
}
