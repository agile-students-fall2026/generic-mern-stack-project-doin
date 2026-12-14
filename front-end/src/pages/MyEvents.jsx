import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { getEvent } from "../api";
import ConfirmationDialog from "../Components/ConfirmationDialog";
import EventCard from "../Components/EventCard";
import EventsTabs from "../Components/EventsTabs";
import Icon from "../Components/Icon";
import { cancelEventAction } from "../eventActions";
import { eventTimestamp } from "../eventFormat";
import "../styles/MyEvents.css";
import useSubmission from "../useSubmission";
import useToast from "../useToast";
import { useOrigin } from "../viewHistory";


export default function MyEvents({ events, currentUser, loading, refreshing, error, onChange }) {
  const origin = useOrigin();
  const [params, setParams] = useSearchParams();
  const activeTab = params.get("tab") === "hosting" ? "hosting" : "joined";
  const [cancelTarget, setCancelTarget] = useState(null);
  const [unknownIds, setUnknownIds] = useState([]);
  const outcomeUnknown = unknownIds.includes(cancelTarget?.id);
  const [cancelledIds, setCancelledIds] = useState([]);
  const headingRef = useRef(null);
  const showSuccess = useToast();
  const cancellation = useSubmission();
  const action = cancelTarget ? cancelEventAction(cancelTarget.title) : null;
  const stillHosting = events?.some((event) => event.id === cancelTarget?.id);

  function finishCancellation(event) {
    setUnknownIds((previous) =>
      previous.filter((id) => id !== cancelTarget.id)
    );

    if (event.status === "cancelled") {
      setCancelledIds((previous) => [...previous, event.id]);
      setCancelTarget(null);
      onChange();
      showSuccess(action.success);
    } else {
      cancellation.setError("The event was not canceled.");
    }
  }

  function confirmCancellation() {
    if (cancellation.pending || outcomeUnknown) return;

    cancellation.submit(async (signal) => {
      try {
        return await action.send(cancelTarget.id, signal);
      } catch (error) {
        if (signal.aborted) throw error;

        try {
          return await getEvent(cancelTarget.id, signal);
        } catch (recoveryError) {
          if (!signal.aborted) {
            setUnknownIds((previous) =>
              previous.includes(cancelTarget.id)
                ? previous
                : [...previous, cancelTarget.id]
            );
          }
          throw recoveryError;
        }
      }
    }, finishCancellation);
  }

  function retryStatus() {
    cancellation.submit(
      (signal) => getEvent(cancelTarget.id, signal),
      finishCancellation
    );
  }
  const userId = currentUser?.id;
  const joinedEvents = events?.filter((event) => userId && event.organizerId !== userId && event.attendeeIds?.includes(userId)) ?? [];
  const hostingEvents = events?.filter(
    (event) =>
      userId &&
      event.organizerId === userId &&
      !cancelledIds.includes(event.id)
  ) ?? [];
  const hosting = activeTab === "hosting";
  const displayedEvents = hosting ? hostingEvents : joinedEvents;
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const updateNow = () => setNow(Date.now());
    updateNow();

    const timer = setInterval(updateNow, 1000);

    window.addEventListener("focus", updateNow);
    document.addEventListener("visibilitychange", updateNow);

    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", updateNow);
      document.removeEventListener("visibilitychange", updateNow);
    };
  }, [refreshing, activeTab]);

  const isPastEvent = (event) =>
    eventTimestamp(
      event.date,
      event.endTime,
      event.timezone || "America/New_York"
    ) <= now;

  const compareEvents = (a, b) =>
    eventTimestamp(a.date, a.startTime, a.timezone || "America/New_York") -
    eventTimestamp(b.date, b.startTime, b.timezone || "America/New_York");

  const upcomingEvents = displayedEvents
    .filter((event) => !isPastEvent(event))
    .sort(compareEvents);

  const pastEvents = displayedEvents
    .filter(isPastEvent)
    .sort((a, b) => compareEvents(b, a));
  const waiting = loading || (refreshing && displayedEvents.length === 0);

  return (
    <main className="my-events-page doin-page doin-page--app">
      <header className="doin-title-row">
        <h1 className="doin-page-title" ref={headingRef} tabIndex={-1}>My Events</h1>
        <Link to="/create-event" state={origin} className="doin-button doin-button--primary" aria-label="Create event">
          <Icon name="plus" /> Create
        </Link>
      </header>
      <EventsTabs />

      <div className="my-events-tabs doin-segments" role="group" aria-label="My event lists">
        {[["joined", "Joined", joinedEvents], ["hosting", "Hosting", hostingEvents]].map(([type, label, list]) => (
          <button
            type="button"
            key={type}
            aria-pressed={activeTab === type}
            aria-controls="my-events-results"
            onClick={() => setParams({ tab: type }, { replace: true })}
          >
            {label}{!loading && (!error || events) && ` (${list.length})`}
          </button>
        ))}
      </div>

      <section id="my-events-results" className="my-events-list" aria-label={hosting ? "Hosting events" : "Joined events"}>
       {!error && waiting && (
        <p role="status">Loading your events...</p>
      )}
    {!error && !waiting && refreshing && (
        <p role="status">Refreshing your events...</p>
      )}
        {error && (
          <div>
            <p role="alert" className="doin-field-error my-events-message">
              {error}
            </p>
            <button
              type="button"
              className="doin-button doin-button--secondary"
              disabled={refreshing}
              onClick={onChange}
            >
              Retry
            </button>
          </div>
        )}
        {!waiting && (!error || displayedEvents.length > 0) && (
          displayedEvents.length > 0
            ? [
              ["Upcoming events", upcomingEvents],
              ["Past events", pastEvents],
            ].map(([label, list]) => (
              <div className="my-events-group" key={label}>
                <h2 className="my-events-group-title">{label}</h2>
                {list.length === 0 && (
                  <p className="my-events-group-empty">
                    No {label.toLowerCase()}.
                  </p>
                )}
                {list.map((event) => (
                  <EventCard key={event.id} event={event} className="my-event-card" from={activeTab}>
                    {hosting && (
                      <>
                        <Link
                          className="doin-button doin-button--secondary my-event-edit-link"
                          to={`/events/${encodeURIComponent(event.id)}/edit?from=hosting`}
                          state={origin}
                          aria-label={`Edit Event: ${event.title}`}
                        >
                          Edit Event
                        </Link>
                        <button type="button" className="doin-button doin-button--danger-outline"
                          aria-label={`Cancel Event: ${event.title}`}
                          onClick={(click) => {
                            click.currentTarget.focus({ preventScroll: true });
                            cancellation.setError("");
                            setCancelTarget(event);
                          }}>
                          Cancel Event
                        </button>
                      </>
                    )}
                  </EventCard>
                ))}
              </div>
            ))
            : <p className="my-events-message" role="status">
              {hosting ? "You haven't created any events yet." : "You haven't joined any events yet."}
            </p>
        )}
      </section>
      <ConfirmationDialog
        action={action}
        pending={cancellation.pending}
        disabled={!stillHosting}
        outcomeUnknown={outcomeUnknown}
        onRetry={retryStatus}
        error={
          outcomeUnknown
            ? "Unable to confirm cancellation. Retry the status check."
            : cancellation.error ||
            (action && !stillHosting
              ? "This event is no longer available."
              : "")
        }
        onConfirm={confirmCancellation}
        allowUnknownDismiss
        onDismiss={() => setCancelTarget(null)}
        fallbackFocusRef={headingRef}
      />
    </main>
  );
}
