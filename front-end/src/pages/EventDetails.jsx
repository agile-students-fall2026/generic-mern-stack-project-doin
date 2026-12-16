import { useId, useRef, useState } from "react";
import { Link } from "react-router";
import { getInterestLabel } from "../../../back-end/src/shared/interestCatalog.js";
import { getEvent, getUserById, joinEvent, leaveEvent } from "../api";
import Avatar from "../Components/Avatar";
import BackButton from "../Components/BackButton";
import ConfirmationDialog from "../Components/ConfirmationDialog";
import EventArtwork from "../Components/EventArtwork";
import Icon from "../Components/Icon";
import { cancelEventAction } from "../eventActions";
import { formatEventDate, formatEventTimeRange, formatEventTimeZone, hasEventEnded } from "../eventFormat";
import "../styles/EventDetails.css";
import useApiData from "../useApiData";
import useEventNow from "../useEventNow";
import useSubmission from "../useSubmission";
import useToast from "../useToast";
import { eventProfilePath, useOrigin, useViewState } from "../viewHistory";

const eventActions = {
  join: {
    title: "Confirm RSVP",
    confirmLabel: "Confirm RSVP",
    dismissLabel: "Cancel",
    pendingLabel: "Joining…",
    success: "RSVP confirmed.",
    send: joinEvent,
  },
  leave: {
    title: "Leave Event?",
    confirmLabel: "Confirm Leave",
    dismissLabel: "Keep RSVP",
    pendingLabel: "Leaving…",
    success: "You left the event.",
    send: leaveEvent,
    destructive: true,
  },

};

async function loadAttendees(key, signal) {
  const results = await Promise.allSettled(JSON.parse(key).map((id) => getUserById(id, signal)));
  const users = results.filter((result) => result.status === "fulfilled").map((result) => result.value);
  return { users, partial: users.length !== results.length };
}

function EventInformation({ event }) {
  const date = formatEventDate(event.date, { includeYear: true });
  const time = formatEventTimeRange(event.startTime, event.endTime, { compact: true });
  const zone = formatEventTimeZone(event.timezone, { long: true });

  const items = [
    ["date", "Date", date],
    ["pin", "Location", event.location],
    ["time", "Time", time],
    ["timezone", "Time zone", zone],
  ];
  return (
    <dl className="event-info" aria-label="Schedule and location">
      {items.map(([icon, label, value]) => value && (
        <div key={label}>
          <dt><Icon name={icon} />{label}</dt>
          <dd className={icon === "pin" ? "event-location" : undefined}>{icon === "date" ? <time dateTime={event.date}>{value}</time> : value}</dd>
        </div>
      ))}
    </dl>
  );
}

function unavailableReason(action, { cancelled, ended, isAttending, isFull, canManage }) {
  if (cancelled) return "This event was canceled.";
  if (ended) return "Event ended.";
  if (action === "join" && isAttending) return "You already joined this event.";
  if (action === "join" && isFull) return "This event is full.";
  if (action === "leave" && !isAttending) return "Your RSVP has already been removed.";
  if (action === "cancel" && !canManage) return "Cancellation is no longer available.";
  return "";
}

const EventDetails = (props) => {
  const event = props.event;
  const currentUser = props.currentUser;
  const onBack = props.onBack;
  const [{ showAttendees }, updateView] = useViewState({ showAttendees: false });
  const origin = useOrigin();
  const attendeeListId = useId();
  const attendeeIds = (event.attendeeIds ?? []).filter((id) => id !== event.organizerId);
  const isHost = currentUser?.id === event.organizerId;
  const cancelled = event.status === "cancelled";
  const now = useEventNow();
  const ended = hasEventEnded(event, now);
  const attendees = useApiData(
    showAttendees && attendeeIds.length > 0 ? JSON.stringify(attendeeIds) : null,
    loadAttendees,
    props.refreshKey,
  );
  const [confirmation, setConfirmation] = useState("");
  const [rsvpOutcomeUnknown, setRsvpOutcomeUnknown] = useState(false);
  const headingRef = useRef(null);
  const { pending, error, setError, submit } = useSubmission();
  const showSuccess = useToast();

  const isAttending = currentUser && attendeeIds.includes(currentUser.id);
  const isFull = attendeeIds.length >= event.capacity;
  const remaining = Math.max(0, event.capacity - attendeeIds.length);
  const spots = `${remaining} guest ${remaining === 1 ? "spot" : "spots"} left`;
  const isCancellation = confirmation === "cancel";
  const cancellationStatus = props.eventCancellations.statusById.get(event.id);
  const outcomeUnknown = isCancellation ? cancellationStatus === "unknown" : rsvpOutcomeUnknown;
  const actionPending = pending || (isCancellation && cancellationStatus === "sending");
  const action = isCancellation ? cancelEventAction(event.title) : eventActions[confirmation];
  const date = formatEventDate(event.date);
  const descriptions = {
    join: `Join ${event.title} at ${event.location}${date ? ` on ${date}` : ""}?`,
    leave: "Your RSVP will be removed and your spot will become available.",
  };
  const unavailable = action && unavailableReason(confirmation, { cancelled, ended, isAttending, isFull, canManage: props.canManage });
  const actionDisabled = !currentUser || Boolean(unavailable);
  const organizerIdentity = (
    <>
      <Avatar src={event.organizerImage} className="event-organizer-avatar" />
      <span>Organized by {event.organizer}</span>
    </>
  );

  function openConfirmation(event, nextAction) {
    if (pending || rsvpOutcomeUnknown || hasEventEnded(props.event)) return;
    event.currentTarget.focus({ preventScroll: true });
    setError("");
    setConfirmation(nextAction);
  }

  function submitAction() {
    if (!action || actionPending || actionDisabled || outcomeUnknown || hasEventEnded(event)) return;

    if (isCancellation) {
      submit((signal) => props.eventCancellations.cancel(event.id, signal), finishCancellation);
      return;
    }

    submit(async (signal) => {
      try {
        return await action.send(event.id, signal);
      } catch (error) {
        if (signal.aborted) {
          throw error;
        }

        let updatedEvent;

        try {
          updatedEvent = await getEvent(event.id, signal);
        } catch {
          if (!signal.aborted) {
            setRsvpOutcomeUnknown(true);
          }
          throw error;
        }

        if (signal.aborted) {
          throw error;
        }

        const hasJoined = updatedEvent.attendeeIds.includes(currentUser.id);

        if (updatedEvent.status === "active") {
          if (confirmation === "join" && hasJoined) {
            return updatedEvent;
          }

          if (confirmation === "leave" && !hasJoined) {
            return updatedEvent;
          }
        }

        props.onEventChange(updatedEvent);
        throw error;
      }
    }, (updatedEvent) => {
      setConfirmation("");
      showSuccess(action.success);

      props.onEventChange(updatedEvent);
    });
  }

  function finishCancellation(updatedEvent) {
    if (updatedEvent.status === "cancelled") {
      setConfirmation("");
      showSuccess(action.success);
      props.onCanceled();
    } else {
      props.onEventChange(updatedEvent);
      setError("The event was not canceled.");
    }
  }

  function retryStatus() {
    if (!action || actionPending || !outcomeUnknown) return;

    if (isCancellation) {
      submit((signal) => props.eventCancellations.check(event.id, signal), finishCancellation);
      return;
    }

    submit(
      (signal) => getEvent(event.id, signal),
      (updatedEvent) => {
        const hasJoined = updatedEvent.attendeeIds.includes(currentUser.id);
        const succeeded = updatedEvent.status === "active" &&
          (confirmation === "join" ? hasJoined : !hasJoined);
        setRsvpOutcomeUnknown(false);
        setConfirmation("");
        if (succeeded) showSuccess(action.success);
        props.onEventChange(updatedEvent);
      },
    );
  }

  return (
    <main className="event-details doin-page doin-page--app">
      {props.refreshing && (<p role="status">Refreshing event details...</p>)}
      <BackButton onClick={onBack} ariaLabel={`Back to ${props.backLabel}`} label={props.backLabel} />

      <article className={`event-details-card${event.title.length > 60 ? " event-details-long" : ""}`}>
        <EventArtwork className="event-details-image" src={event.imageUrl} />

        <div className="event-details-content">
          <header className="event-details-header">
            <div className="event-detail-title">
              <h1 className="doin-page-title" ref={headingRef} tabIndex={-1}>{event.title}</h1>
              <span className="event-card-category">{getInterestLabel(event.category)}</span>
            </div>
            <div className="event-organizer">
              {isHost ? (
                <div className="event-organizer-identity">{organizerIdentity}</div>
              ) : (
                <Link to={eventProfilePath(event.organizerId, event.id, props.editSearch)}
                  state={origin} className="event-organizer-identity event-organizer-link">
                  {organizerIdentity}
                </Link>
              )}
              {isHost && <span className="event-hosted-state">Hosted by you</span>}
            </div>
          </header>

          {cancelled && <p role="status" className="event-cancelled">This event was canceled.</p>}
          {!cancelled && ended && <p role="status" className="event-ended">Event ended</p>}
          <EventInformation event={event} />

          <section className="event-section event-attendance">
            <h2>{ended ? "Attendance" : "Who's going?"}</h2>
            <div className="attendee-summary">
              <p className="attendee-count">{attendeeIds.length}/{event.capacity} {ended ? "attended" : "attending"}</p>
              <p className="spots-remaining">{cancelled || ended ? "RSVP closed" : spots}</p>
              <div className="attendee-progress" aria-hidden="true">
                <div
                  className="attendee-progress-fill"
                  style={{
                    width: `${event.capacity > 0 ? Math.min(100, (attendeeIds.length / event.capacity) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className="event-participation-actions">
              {currentUser && !isHost && !cancelled && !ended && (
                <div className="rsvp-actions">
                  {isAttending && (
                    <p className="rsvp-status" role="status">
                      You are attending this event.
                    </p>
                  )}
                  <button
                    type="button"
                    className={`doin-button doin-button--${isAttending ? "secondary" : "primary"}`}
                    disabled={!isAttending && isFull}
                    onClick={(event) => openConfirmation(event, isAttending ? "leave" : "join")}
                  >
                    {isAttending ? "Leave Event" : isFull ? "Event Full" : "Join Event"}
                  </button>
                </div>
              )}

            </div>
            <button
              type="button"
              className="attendee-toggle"
              onClick={() => updateView({ showAttendees: !showAttendees })}
              aria-expanded={showAttendees}
              aria-label={showAttendees ? "Hide Attendees" : "Show Attendees"}
              aria-controls={attendeeListId}
            >
              <Icon name="down" /> Attendees <span>({attendeeIds.length})</span>
            </button>
            <div className="attendee-list" id={attendeeListId} hidden={!showAttendees}>
              {showAttendees && (
                <>
                  {attendees.loading && (<p role="status">Loading attendees...</p>)}

                  {!attendees.loading && attendees.refreshing && (<p role="status">Refreshing attendees...</p>)}
                  {!attendees.loading && !attendees.refreshing && (attendees.error || attendees.data?.partial) && (
                    <>
                      <p className="doin-field-error" role="alert">
                        {attendees.error || "Some attendee profiles could not be loaded."}
                      </p>
                      <button type="button" className="doin-button doin-button--secondary" onClick={attendees.invalidate}>
                        Retry attendee profiles
                      </button>
                    </>
                  )}
                  {attendeeIds.length === 0 && <p>No attendees yet.</p>}
                  {attendees.data?.users.length > 0 && (
                    <ul>
                      {attendees.data.users.map((user) => (
                        <li className="attendee" key={user.id}>
                          {user.id === currentUser.id ? (
                            <div className="attendee-row attendee-self">
                              <Avatar src={user.imageUrl} className="attendee-image" />
                              <strong>{user.name}</strong>
                              <span className="attendee-you">You</span>
                            </div>
                          ) : (
                            <Link className="attendee-row" state={origin}
                              to={eventProfilePath(user.id, event.id, props.editSearch)}
                              aria-label={`View ${user.name}'s profile`}>
                              <Avatar src={user.imageUrl} className="attendee-image" />
                              <strong>{user.name}</strong>
                              <Icon name="next" />
                            </Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </section>

          {props.canManage && !ended && (
            <section className="event-section event-section--plain">
              <h2>Manage event</h2>
              <div className="event-management-actions">
                <Link className="doin-button doin-button--secondary" to={{ pathname: "edit", search: props.editSearch }} state={origin}><Icon name="edit" /> Edit Event</Link>
                <button
                  type="button"
                  className="doin-button doin-button--danger-outline"
                  onClick={(event) => openConfirmation(event, "cancel")}
                >
                  Cancel Event
                </button>
              </div>
            </section>
          )}

          <section className="event-section event-section--plain">
            <h2>About this event</h2>
            <p className="event-description">{event.description}</p>
          </section>

          {!action && error && <p className="doin-field-error" role="alert">{error}</p>}
          <ConfirmationDialog
            action={action && {
              ...action,
              description: outcomeUnknown
                ? "The result is unknown. Retry the status check before trying again."
                : action.description ?? descriptions[confirmation],
              pendingLabel: outcomeUnknown
                ? "Checking status..."
                : action.pendingLabel,
            }}
            pending={actionPending}
            disabled={actionDisabled}
            error={unavailable || error}
            outcomeUnknown={outcomeUnknown}
            allowUnknownDismiss={isCancellation || ended}
            onRetry={retryStatus}
            onConfirm={submitAction}
            onDismiss={() => {
              if (isCancellation || ended || !outcomeUnknown) setConfirmation("");
            }}
            fallbackFocusRef={headingRef}
          />
        </div>
      </article>
    </main>
  );
};

export default EventDetails;
