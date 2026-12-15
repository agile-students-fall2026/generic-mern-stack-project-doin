import { useEffect, useRef, useState } from "react";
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

export default function useRelationships(userId, refreshKey, routeKey) {
  const { data, error, loading, refreshing, invalidated, invalidate } = useApiData(
    userId,
    loadRelationships,
    refreshKey,
  );

  const [pendingAction, setPendingAction] = useState(null);
  const [actionError, setActionError] = useState(null);
  const activeRequest = useRef(null);
  const showSuccess = useToast();
  const busy = Boolean(pendingAction || invalidated || refreshing);

  useEffect(() => () => activeRequest.current?.abort(), []);

  async function change(action, send) {
    if (!userId || !data || error || loading || busy || activeRequest.current) {
      return false;
    }

    const controller = new AbortController();
    activeRequest.current = controller;

    const feedback = connectionFeedback[action.type];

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
        setActionError({
          userId,
          routeKey,
          message: `${feedback.failure} ${error.message}`
        });

        invalidate();
      }

      return false;
    } finally {
      activeRequest.current = null;

      if (!controller.signal.aborted) {
        setPendingAction(null);
      }
    }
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
      { id: personId, type: "disconnect" },
      (signal) => disconnectUser(userId, personId, signal)
    ),
    send: (personId) => change(
      { id: personId, type: "send" },
      (signal) => sendConnectionRequest(personId, signal)
    ),
    respond: (requestId, status) => change(
      { id: requestId, type: status },
      (signal) => updateConnectionRequest(requestId, status, signal)
    ),
  };
}