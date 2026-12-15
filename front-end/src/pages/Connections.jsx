import { Link } from "react-router";
import Avatar from "../Components/Avatar";
import Icon from "../Components/Icon";
import { useOrigin } from "../viewHistory";
import { getUserById, getUsers } from "../api";
import useApiData from "../useApiData";
import "./Connections.css";

function PersonLink({ person }) {
  const origin = useOrigin();
  return (
    <Link
      className="connection-profile-link"
      state={origin}
      to={`/connections/${encodeURIComponent(person.id)}`}
      aria-label={`View ${person.name}'s profile`}
    >
      <Avatar src={person.imageUrl} className="connection-avatar" />
      <div className="connection-identity">
        <span className="connection-name">{person.name}</span>
        {person.username && <span className="connection-username">@{person.username.replace(/^@/, "")}</span>}
      </div>
      <Icon name="next" />
    </Link>
  );
}

function ConnectionCard({ person, kind, children }) {
  return (
    <article className={`doin-card connection-user connection-${kind}`}>
      <PersonLink person={person} />
      {children && <div className="connection-request-actions">{children}</div>}
    </article>
  );
}

const loadDirectory = (_, signal) => getUsers(signal);

function loadRequestProfiles(key, signal) {
  return Promise.all(JSON.parse(key).map((id) => getUserById(id, signal)));
}

export default function Connections({ userId, relationships, refreshKey }) {
  const { data, error, actionError, busy, pendingAction, pendingMessage, refreshing, send, respond, retry } = relationships;
  const { connectedUsers = [], incomingRequests = [], outgoingRequests = [] } = data ?? {};
  const directory = useApiData(userId, loadDirectory, refreshKey);
  const availableUsers = directory.data ?? [];
  const profiles = new Map([...availableUsers, ...connectedUsers].map((person) => [person.id, person]));
  const pendingIds = [
    ...incomingRequests.map((request) => request.senderId),
    ...outgoingRequests.map((request) => request.recipientId),
  ];
  const missingIds = [...new Set(pendingIds.filter((id) => !profiles.has(id)))].sort();

const requestProfiles = useApiData(
  missingIds.length > 0 ? JSON.stringify(missingIds) : null,
  loadRequestProfiles,
  refreshKey,
);
  for (const person of requestProfiles.data ?? []) {
    profiles.set(person.id, person);
  }

  const requestPerson = (id, requestId) => ({
    ...(profiles.get(id) ?? { id, name: "Profile unavailable" }),
    requestId,
  });
  const incomingPeople = incomingRequests.map((request) => requestPerson(request.senderId, request.id));
  const sentPeople = outgoingRequests.map((request) => requestPerson(request.recipientId, request.id));
  const connectedIds = new Set(connectedUsers.map((person) => person.id));
  const incomingIds = new Set(incomingPeople.map((person) => person.id));
  const outgoingIds = new Set(sentPeople.map((person) => person.id));
  const suggestedUsers = availableUsers.filter((person) =>
    person.id !== userId && !connectedIds.has(person.id) && !incomingIds.has(person.id) && !outgoingIds.has(person.id)
  ).slice(0, 3);
  const loading = relationships.loading;
  const checking = refreshing;
  const suggestionsLoading = directory.loading;
  const suggestionsRefreshing = directory.refreshing;

  function actionProps(id, type) {
    return { disabled: busy, "aria-busy": pendingAction?.id === id && pendingAction?.type === type };
  }

  return (
    <main className="connections-page doin-page doin-page--app">
      <h1 className="doin-page-title">Connections</h1>
      {actionError && <p className="doin-field-error connection-message" role="alert">{actionError}</p>}
      {error && (
  <div>
    <p className="doin-field-error connection-message" role="alert">
      {error}
    </p>

    <button
      type="button"
      className="doin-button doin-button--secondary"
      onClick={retry}
      disabled={busy}
    >
      Retry connections
    </button>
  </div>
)}

      {!error && !loading && checking && (
        <p role="status">Checking connection status...</p>
      )}

      {pendingMessage && (
        <p className="connection-message" role="status">
          {pendingMessage}
        </p>
      )}

      {busy && !pendingMessage && !checking && (
        <p className="doin-sr-only" role="status">
          Updating connections…
        </p>
      )}

      {!error && loading && <p role="status">Loading connections...</p>}

      {!error && !loading && data && (
        <>
          {requestProfiles.loading && (
            <p role="status">Loading request profiles...</p>
          )}

          {!requestProfiles.loading && requestProfiles.refreshing && (
            <p role="status">Refreshing request profiles...</p>
          )}

          {requestProfiles.error && (
            <div className="browse-message">
              <p
                className="doin-field-error connection-message"
                role="alert"
              >
                Request profiles could not be loaded. {requestProfiles.error}
              </p>

              <button
                type="button"
                className="doin-button doin-button--secondary"
                onClick={requestProfiles.invalidate}
                disabled={requestProfiles.loading || requestProfiles.refreshing}
              >
                Retry request profiles
              </button>
            </div>
          )}

          <section className="connections-section">
            <h2>Incoming requests</h2>
            {incomingPeople.length === 0 && !refreshing && (
  <div className="connection-empty">
    <p><strong>No incoming requests.</strong></p>

    <p>
      Connection requests from other people will appear here.
    </p>
  </div>
)}
            {incomingPeople.map((user) => (
              <ConnectionCard person={user} kind="request" key={user.requestId}>
                <button
                  type="button"
                  className="doin-button doin-button--primary connection-accept"
                  onClick={() => respond(user.requestId, "accepted")}
                  {...actionProps(user.requestId, "accepted")}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="doin-button doin-button--secondary connection-decline"
                  onClick={() => respond(user.requestId, "declined")}
                  {...actionProps(user.requestId, "declined")}
                >
                  Decline
                </button>
              </ConnectionCard>
            ))}
          </section>

          <section className="connections-section">
            <h2>Outgoing requests</h2>
           {sentPeople.length === 0 && !refreshing && (
  <div className="connection-empty">
    <p><strong>No sent requests yet.</strong></p>

    <p>
      Explore Discover People to find someone you would
      like to connect with.
    </p>
  </div>
)}
            {sentPeople.map((person) => (
              <ConnectionCard person={person} kind="outgoing" key={person.id}>
                <button
                  type="button"
                  className="doin-button doin-button--danger-outline"
                  onClick={() => respond(person.requestId, "cancelled")}
                  {...actionProps(person.requestId, "cancelled")}
                >
                  Cancel request
                </button>
              </ConnectionCard>
            ))}
          </section>

          <section className="connections-section">
            <h2>Accepted connections</h2>
            {connectedUsers.length === 0 && !refreshing && (
  <div className="connection-empty">
    <p><strong>No accepted connections yet.</strong></p>

    <p>
      Meet new people and start building your connections.
    </p>

    <Link
      to="/discover"
      className="doin-button doin-button--secondary"
    >
      Find people to connect with
    </Link>
  </div>
)}
            {connectedUsers.map((user) => (
              <ConnectionCard person={user} kind="accepted" key={user.id} />
            ))}
          </section>

          <section className="connections-section">
            <h2>Suggested People</h2>

            {suggestionsLoading && (
              <p role="status">Loading suggestions...</p>
            )}

            {!suggestionsLoading && suggestionsRefreshing && (
              <p role="status">Refreshing suggestions...</p>
            )}

            {directory.error && (
              <>
                <p
                  className="doin-field-error connection-message"
                  role="alert"
                >
                  Suggestions could not be loaded. {directory.error}
                </p>

                <button
                  type="button"
                  className="doin-button doin-button--secondary"
                  onClick={directory.invalidate}
                  disabled={suggestionsLoading || suggestionsRefreshing}
                >
                  Retry suggestions
                </button>
              </>
            )}

            {!directory.error &&
              !suggestionsLoading &&
              !suggestionsRefreshing &&
              !checking &&
              !suggestedUsers.length && (
                <div className="connection-empty">
                  <p><strong>No suggestions right now.</strong></p>

                  <p>
                    Explore events to meet people who share your interests.
                  </p>

                  <Link
                    to="/events"
                    className="doin-button doin-button--secondary"
                  >
                    Discover events
                  </Link>
                </div>
              )}

            {suggestedUsers.map((user) => (
              <ConnectionCard person={user} kind="suggested" key={user.id}>
                <button
                  type="button"
                  className="doin-button doin-button--primary"
                  onClick={() => send(user.id)}
                  {...actionProps(user.id, "send")}
                >
                  Connect
                </button>
              </ConnectionCard>
            ))}

            <Link
              to="/discover"
              className="doin-button connection-discover-more"
            >
              <Icon name="next" /> Discover more people
            </Link>
          </section>
        </>
      )}
    </main>
  );
}
