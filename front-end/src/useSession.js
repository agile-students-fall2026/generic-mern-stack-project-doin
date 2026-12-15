import { useCallback, useEffect, useRef, useState } from "react";
import {
  advanceAuthGeneration,
  getMyUser,
  isSessionError,
  listenForSessionFailures,
  logIn,
  logOut,
  registerAccount,
} from "./api";
import useForegroundRefresh from "./useForegroundRefresh";

export function signedInPath(user) {
  if (user.profileComplete) return "/discover";
  return user.interests.length > 0 ? "/setup-profile" : "/select-interests";
}

function sessionMessage(error, wasSignedIn) {
  if (error?.code === "TOKEN_EXPIRED") return "Your session has expired. Please sign in again.";
  if (error && (error.code !== "AUTH_REQUIRED" || wasSignedIn)) {
    return "Your session ended. Please sign in again.";
  }
}

export function useSession() {
  const [session, setSession] = useState({ status: "loading" });
  const [authPending, setAuthPending] = useState(false);
  const currentSession = useRef(session);
  const restoreController = useRef(null);
  const activeOperation = useRef(false);
  const needsRevalidation = useRef(false);
  const foregroundRevision = useForegroundRefresh();

  const publish = useCallback((next) => {
    currentSession.current = next;
    setSession(next);
  }, []);

 const endSession = useCallback((
  error,
  afterLogout = false,
  authNotice
) => {
  restoreController.current?.abort();
  advanceAuthGeneration();

  publish({
    status: "signed-out",
    afterLogout,
    authNotice,
    message: afterLogout
      ? undefined
      : sessionMessage(error, Boolean(currentSession.current.user)),
  });
}, [publish]);

  const checkSession = useCallback(async ({ showLoading = false, afterLogout = false } = {}) => {
    restoreController.current?.abort();
    const controller = new AbortController();
    restoreController.current = controller;
    if (showLoading && !currentSession.current.user) publish({ status: "loading" });

    try {
      const user = await getMyUser(controller.signal);
      if (controller.signal.aborted) return false;
      if (currentSession.current.user?.id !== user.id) advanceAuthGeneration();
      needsRevalidation.current = false;
      publish({ status: "signed-in", user });
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      if (isSessionError(error)) {
        needsRevalidation.current = false;
        const previous = currentSession.current;
        // A lost logout response can leave the browser holding a revoked cookie.
        if (afterLogout || (!previous.afterLogout &&
          (previous.status !== "signed-out" || error.code !== "AUTH_REQUIRED"))) {
          endSession(error, afterLogout);
        }
        return true;
      }
      if (!currentSession.current.user && currentSession.current.status !== "signed-out") {
        publish({ status: "error", error: error.message });
      }
      return false;
    }
  }, [endSession, publish]);

  const restoreSession = useCallback(() => {
    if (!activeOperation.current) void checkSession({ showLoading: true });
  }, [checkSession]);

  useEffect(() => {
    try {
      // Remove the legacy identity if this tab was opened before the migration.
      window.sessionStorage.removeItem("doin.currentUserId");
    } catch {
      // Storage can be unavailable and is not required for authentication.
    }
    const stopListening = listenForSessionFailures((error) => {
      if (!activeOperation.current && currentSession.current.user) endSession(error);
    });
    restoreSession();
    return () => {
      stopListening();
      restoreController.current?.abort();
    };
  }, [endSession, restoreSession]);

  useEffect(() => {
    if (foregroundRevision > 0 && !activeOperation.current) void checkSession();
  }, [checkSession, foregroundRevision]);

  useEffect(() => {
    function revalidateRestoredPage(event) {
      if (event.persisted && !activeOperation.current) void checkSession();
    }
    window.addEventListener("pageshow", revalidateRestoredPage);
    return () => window.removeEventListener("pageshow", revalidateRestoredPage);
  }, [checkSession]);

  async function changeAuthentication(send, afterLogout = false, authNotice) {
    if (activeOperation.current) throw new Error("Please wait for the current authentication request to finish.");

    activeOperation.current = true;
    setAuthPending(true);
    restoreController.current?.abort();
    advanceAuthGeneration();

    try {
      if (needsRevalidation.current && !await checkSession({ afterLogout })) {
        throw new Error("Couldn't verify your session. Check your connection and try again.");
      }

      let user;
      try {
        user = await send();
      } catch (error) {
        // An interrupted response can arrive after the server has already changed the cookie.
        if (!error.status || error.status < 300 || error.status >= 500) {
          needsRevalidation.current = true;
          await checkSession({ afterLogout });
        } else if (currentSession.current.status === "loading") {
          // The operation superseded the first restore, even if credentials were rejected.
          await checkSession();
        }
        throw error;
      }

      if (afterLogout) endSession(undefined, true, authNotice);
      else publish({ status: "signed-in", user, authNotice });
    } finally {
      advanceAuthGeneration();
      activeOperation.current = false;
      setAuthPending(false);
    }
  }

  function updateSessionUser(user) {
    if (activeOperation.current || currentSession.current.user?.id !== user.id) return;
    restoreController.current?.abort();
    publish({ status: "signed-in", user });
  }

  return {
    session,
    restoreSession,
    updateSessionUser,
    authPending,
    foregroundRevision,
   login: (credentials) => changeAuthentication(
  () => logIn(credentials),
  false,
  "Logged in successfully."
),

register: (fields) => changeAuthentication(
  () => registerAccount(fields),
  false,
  "Account created successfully."
),

logout: () => changeAuthentication(
  logOut,
  true,
  "Logged out successfully."
),
  };
}
