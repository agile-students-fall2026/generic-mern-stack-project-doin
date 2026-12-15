import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import ConfirmationDialog from "../Components/ConfirmationDialog";
import EventCard from "../Components/EventCard";
import EventsTabs from "../Components/EventsTabs";
import Icon from "../Components/Icon";
import { cancelEventAction } from "../eventActions";
import { eventTimestamp, hasEventEnded } from "../eventFormat";
import "../styles/MyEvents.css";
import useSubmission from "../useSubmission";
import useEventNow from "../useEventNow";
import useToast from "../useToast";
import { useOrigin } from "../viewHistory";


export default function MyEvents({ events, currentUser, loading, refreshing, error, onChange, eventCancellations }) {
  const origin = useOrigin();
  const [params, setParams] = useSearchParams();
  const activeTab = params.get("tab") === "hosting" ? "hosting" : "joined";
  const [cancelTarget, setCancelTarget] = useState(null);
  const status = eventCancellations.statusById.get(cancelTarget?.id);
  const outcomeUnknown = status === "unknown";
  const headingRef = useRef(null);
  const showSuccess = useToast();
  const cancellation = useSubmission();
  const action = cancelTarget ? cancelEventAction(cancelTarget.title) : null;
  const hostedEvent = events?.find((event) => event.id === cancelTarget?.id);
  const now = useEventNow();
  const ended = hostedEvent && hasEventEnded(hostedEvent, now);

  function finishCancellation(event) {
    if (event.status === "cancelled") {
      setCancelTarget(null);
      onChange();
      showSuccess(action.success);
    } else {
      cancellation.setError("The event was not canceled.");
    }
  }

  function confirmCancellation() {
    if (cancellation.pending || status || !hostedEvent || hasEventEnded(hostedEvent)) return;
    cancellation.submit(
      (signal) => eventCancellations.cancel(cancelTarget.id, signal),
      finishCancellation,
    );
  }

  function retryStatus() {
    cancellation.submit(
      (signal) => eventCancellations.check(cancelTarget.id, signal),
      finishCancellation
    );
  }
  const userId = currentUser?.id;
  const joinedEvents = events?.filter((event) => userId && event.organizerId !== userId && event.attendeeIds?.includes(userId)) ?? [];
  const hostingEvents = events?.filter(
    (event) =>
      userId &&
      event.organizerId === userId &&
      eventCancellations.statusById.get(event.id) !== "cancelled"
  ) ?? [];
  const hosting = activeTab === "hosting";
  const displayedEvents = hosting ? hostingEvents : joinedEvents;
  const isPastEvent = (event) => hasEventEnded(event, now);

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
                  <EventCard key={event.id} event={event} className="my-event-card" from={activeTab} ended={label === "Past events"}>
                    {hosting && label === "Upcoming events" && (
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
        pending={cancellation.pending || status === "sending"}
        disabled={!hostedEvent || ended || status === "cancelled"}
        outcomeUnknown={outcomeUnknown}
        onRetry={retryStatus}
        error={
          outcomeUnknown
            ? "Unable to confirm cancellation. Retry the status check."
            : (ended ? "Event ended." : cancellation.error) ||
            (action && !hostedEvent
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
