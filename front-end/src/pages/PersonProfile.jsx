import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useParams } from "react-router";
import { getUserById } from "../api";
import ConfirmationDialog from "../Components/ConfirmationDialog";
import Icon from "../Components/Icon";
import BackButton from "../Components/BackButton";
import normalizePerson from "../normalizePerson";
import PersonDetails from "../PersonDetails";
import useApiData from "../useApiData";
import { eventProfileOrigin, useReturnTo } from "../viewHistory";

export default function PersonProfile({ currentUser, relationships, refreshKey, fromConnections }) {
  const { personId } = useParams();
  const isOwnProfile = personId === currentUser.id;
  const personData = useApiData(isOwnProfile ? null : personId, getUserById, refreshKey);
  const { search } = useLocation();
  const eventOrigin = fromConnections ? "" : eventProfileOrigin(search);
  const onBack = useReturnTo(eventOrigin || (fromConnections ? "/connections" : "/discover"));
  const backLabel = eventOrigin ? "Event Details" : fromConnections ? "Connections" : "People";
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const fallbackFocus = useRef(null);

  const { data, loading, error, busy, actionError, pendingAction, pendingMessage, disconnect, send, respond, refreshing, retry } = relationships;

  const connected = data?.connectedUsers.some((user) => user.id === personId);
  const lastConfirmed = useRef(null);
  const checkingStatus = loading || refreshing;
  const outcomeUnknown = checkingStatus || Boolean(error);
  const disconnectPending = pendingAction?.type === "disconnect";
  const invalidateProfile = personData.invalidate;

  useEffect(() => {
    if (isOwnProfile || !data || outcomeUnknown || busy) return;

    const previous = lastConfirmed.current;

    lastConfirmed.current = {
      personId,
      userId: currentUser.id,
      connected
    };

    if (
      previous?.personId === personId &&
      previous.userId === currentUser.id &&
      previous.connected !== connected
    ) {
      invalidateProfile();
    }

    if (confirmDisconnect && !connected) {
      setConfirmDisconnect(false);
    }
  }, [
    isOwnProfile,
    data,
    outcomeUnknown,
    busy,
    connected,
    personId,
    currentUser.id,
    confirmDisconnect,
    invalidateProfile
  ]);

  if (isOwnProfile) return <Navigate to="/profile" replace />;

  if (personData.loading || personData.error) {
    return (
      <main className="doin-page doin-page--app">
        <BackButton onClick={onBack} ariaLabel={`Back to ${backLabel}`} label={backLabel} />
        {personData.loading ? (
  <p role="status">Loading profile...</p>
) : (
  <div className="browse-message">
    <p role="alert" className="doin-field-error">
      {personData.error}
    </p>

    <button
      type="button"
      className="doin-button doin-button--secondary"
      onClick={personData.invalidate}
    >
      Retry profile
    </button>
  </div>
)}
      </main>
    );
  }

  const person = normalizePerson(personData.data, currentUser.interests);
  const incoming = data?.incomingRequests.find((request) => request.senderId === personId);
  const outgoing = data?.outgoingRequests.find((request) => request.recipientId === personId);

  return (
    <PersonDetails
      person={person}
      onBack={onBack}
      backLabel={backLabel}
      backAriaLabel={`Back to ${backLabel}`}
      headingRef={fallbackFocus}
    >
      {personData.refreshing && (
        <p role="status">Refreshing profile...</p>
      )}

      {!confirmDisconnect && pendingMessage && (
        <p role="status">{pendingMessage}</p>
      )}

      {!confirmDisconnect && checkingStatus && !error && (
        <p role="status">Checking connection status...</p>
      )}

      {!confirmDisconnect && actionError && (
        <p role="alert">{actionError}</p>
      )}

      {!confirmDisconnect && error && (
        <>
          <p role="alert">{error}</p>

          <button
            type="button"
            className="doin-button doin-button--secondary"
            onClick={retry}
            disabled={busy}
          >
            Retry connections
          </button>
        </>
      )}

      {connected && (
        <div className="user-profile-secondary-actions">
          <p className="profile-connection-status">
            <Icon name="check" /> Connected
          </p>

          <button
            type="button"
            className="doin-button doin-button--danger-outline"
            disabled={busy}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              setConfirmDisconnect(true);
            }}
          >
            Disconnect
          </button>
        </div>
      )}

      <ConfirmationDialog
        action={confirmDisconnect ? {
          title: "Disconnect from this person?",
          description: `Remove your connection with ${person.name}? You can send another request later.`,
          confirmLabel: "Disconnect",
          dismissLabel: "Keep connection",
          pendingLabel: disconnectPending
            ? "Disconnecting…"
            : "Checking status...",
          destructive: true,
        } : null}
        pending={disconnectPending || checkingStatus}
        disabled={!connected || busy}
        outcomeUnknown={outcomeUnknown}
        onRetry={retry}
        error={
          error || actionError ||
          (!connected && !outcomeUnknown
            ? "This connection no longer exists."
            : "")
        }
        onConfirm={async () => {
          if (await disconnect(personId)) {
            setConfirmDisconnect(false);
          }
        }}
        onDismiss={() => setConfirmDisconnect(false)}
        fallbackFocusRef={fallbackFocus}
      />

      {incoming && !connected && (
        <div className="user-profile-secondary-actions">
          <button
            type="button"
            className="doin-button doin-button--primary"
            disabled={busy}
            aria-busy={
              pendingAction?.id === incoming.id &&
              pendingAction?.type === "accepted"
            }
            onClick={() => respond(incoming.id, "accepted")}
          >
            Accept
          </button>

          <button
            type="button"
            className="doin-button doin-button--secondary"
            disabled={busy}
            aria-busy={
              pendingAction?.id === incoming.id &&
              pendingAction?.type === "declined"
            }
            onClick={() => respond(incoming.id, "declined")}
          >
            Decline
          </button>
        </div>
      )}

      {data && !connected && !incoming && (
        <button
          type="button"
          className={`doin-button doin-button--${outgoing ? "secondary" : "primary"}`}
          disabled={busy}
          aria-busy={
            outgoing
              ? pendingAction?.id === outgoing.id &&
                pendingAction?.type === "cancelled"
              : pendingAction?.id === personId &&
                pendingAction?.type === "send"
          }
          onClick={() =>
            outgoing
              ? respond(outgoing.id, "cancelled")
              : send(personId)
          }
        >
          {outgoing ? "Cancel request" : "Send connection request"}
        </button>
      )}
    </PersonDetails>
  );
}