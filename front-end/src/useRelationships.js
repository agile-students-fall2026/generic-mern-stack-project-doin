import { useCallback, useEffect, useRef, useState } from "react";
import {
  disconnectUser,
  getConnections,
  getConnectionRequests,
  sendConnectionRequest,
  updateConnectionRequest,
} from "./api";
import useApiData from "./useApiData";
import useToast from "./useToast";

const connectionFeedback = {
  send: {
    pending: "Sending connection request…",
    success: "Connection request sent.",
    failure: "Could not confirm that the request was sent."
  },
  accepted: {
    pending: "Accepting connection request…",
    success: "Connection request accepted.",
    failure: "Could not confirm acceptance."
  },
  declined: {
    pending: "Declining connection request…",
    success: "Connection request declined.",
    failure: "Could not confirm the decline."
  },
  cancelled: {
    pending: "Cancelling connection request…",
    success: "Connection request cancelled.",
    failure: "Could not confirm cancellation."
  },
  disconnect: {
    pending: "Disconnecting…",
    success: "Connection removed.",
    failure: "Could not confirm disconnection."
  }
};

async function loadRelationships(userId, signal) {
  const [connectedUsers, requests] = await Promise.all([
    getConnections(userId, signal),
    getConnectionRequests(userId, signal),
  ]);

  return {
    connectedUsers,
    incomingRequests: requests.filter((request) => request.recipientId === userId),
    outgoingRequests: requests.filter((request) => request.senderId === userId),
  };
}

function recoveredMessage(action, data) {
  const connected = data.connectedUsers.some((user) => user.id === action.personId);
  switch (action.type) {
    case "send":
      if (connected) return "You’re connected.";
      if (data.outgoingRequests.some((request) => request.recipientId === action.personId)) {
        return connectionFeedback.send.success;
      }
      if (data.incomingRequests.some((request) => request.senderId === action.personId)) {
        return "This person has already sent you a request.";
      }
      return "";
    case "disconnect":
      return connected ? "" : connectionFeedback.disconnect.success;
    case "accepted":
      if (connected) return connectionFeedback.accepted.success;
      break;
  }

  const pending = [...data.incomingRequests, ...data.outgoingRequests]
    .some((request) => request.id === action.id);
  // The status API only exposes pending requests, so it cannot distinguish
  // a decline from a cancellation by the other person.
  return pending ? "" : "This connection request is no longer pending.";
}

export default function useRelationships(userId, refreshKey, routeKey) {
  const [pendingAction, setPendingAction] = useState(null);
  const [actionError, setActionError] = useState(null);
  const activeRequest = useRef(null);
  const recovery = useRef(null);
  const showSuccess = useToast();
  const load = useCallback(async (id, signal) => {
    const result = await loadRelationships(id, signal);
    const failed = recovery.current;
    if (!signal.aborted && failed?.userId === id) {
      recovery.current = null;
      const message = recoveredMessage(failed.action, result);
      if (message) {
        setActionError(null);
        showSuccess(message);
      }
    }
    return result;
  }, [showSuccess]);
  const { data, error, loading, refreshing, invalidated, invalidate } = useApiData(
    userId,
    load,
    refreshKey,
  );
  const busy = Boolean(pendingAction || invalidated || refreshing);

  useEffect(() => () => activeRequest.current?.abort(), []);

  async function change(action, send) {
    if (!userId || !data || error || loading || busy || activeRequest.current) {
      return false;
    }

    const controller = new AbortController();
    activeRequest.current = controller;
    const feedback = connectionFeedback[action.type];

    recovery.current = null;
    setPendingAction(action);
    setActionError(null);

    try {
      await send(controller.signal);
      if (controller.signal.aborted) return false;

      invalidate();
      showSuccess(feedback.success);
      return true;
    } catch (error) {
      if (!controller.signal.aborted) {
        recovery.current = { userId, action };
        setActionError({
          userId,
          routeKey,
          message: `${feedback.failure} ${error.message}`,
        });
        invalidate();
      }

      return false;
    } finally {
      activeRequest.current = null;
      if (!controller.signal.aborted) setPendingAction(null);
    }
  }

  return {
    data,
    error,
    loading,
    refreshing,
    retry: invalidate,
    busy,
    pendingAction,
    pendingMessage: pendingAction
      ? connectionFeedback[pendingAction.type].pending
      : "",
    actionError: actionError && actionError.userId === userId && actionError.routeKey === routeKey
      ? actionError.message
      : "",
    disconnect: (personId) => change(
      { id: personId, personId, type: "disconnect" },
      (signal) => disconnectUser(userId, personId, signal)
    ),
    send: (personId) => change(
      { id: personId, personId, type: "send" },
      (signal) => sendConnectionRequest(personId, signal)
    ),
    respond: (requestId, status) => {
      const incoming = data?.incomingRequests.find((request) => request.id === requestId);
      return change(
        { id: requestId, personId: incoming?.senderId, type: status },
        (signal) => updateConnectionRequest(requestId, status, signal),
      );
    },
  };
}
