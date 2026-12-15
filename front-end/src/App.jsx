import {
  BrowserRouter,
  Link,
  matchPath,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router";

import Welcome from "./pages/Welcome";
import Login from "./pages/Login";
import Register from "./pages/Register";
import SelectInterests from "./pages/SelectInterests";
import SetupProfile from "./pages/SetupProfile";
import Profile from "./pages/Profile";
import EditProfile from "./pages/EditProfile";
import MyEvents from "./pages/MyEvents";
import DiscoverPeople from "./DiscoverPeople";
import PersonProfile from "./pages/PersonProfile";
import Explore from "./Explore";
import EventPage from "./pages/EventPage";
import Connections from "./pages/Connections";
import Layout from "./Components/Layout";
import CreateEvent from "./pages/CreateEvent";
import EditEvent from "./pages/EditEvent";
import SessionBoundary from "./Components/SessionBoundary";
import ToastProvider from "./Components/ToastProvider";
import { getUserEvents } from "./api";
import { useAuth } from "./AuthContext";
import AuthProvider from "./AuthProvider";
import useApiData from "./useApiData";
import useEventCancellations from "./useEventCancellations";
import useRelationships from "./useRelationships";
import { signedInPath } from "./useSession";
import { useEffect } from "react";
import useToast from "./useToast";

function loadMyEvents(userId, signal) {
  return getUserEvents(userId, undefined, signal);
}

function PageNotFound({ user }) {
  const content = (
    <main className="doin-page">
      <h1 className="doin-page-title">Page not found</h1>
      <p>This address doesn’t match a page in Doin.</p>
      <Link className="doin-button doin-button--primary" to={user ? signedInPath(user) : "/"} replace>
        {user?.profileComplete ? "Go to Discover People" : user ? "Continue setup" : "Go to Welcome"}
      </Link>
    </main>
  );

  return user?.profileComplete ? <Layout>{content}</Layout> : content;
}

function AppRoutes() {
  const { session } = useAuth();
  const identity = session.user ? `user:${session.user.id}` : "signed-out";
  return (
    <ToastProvider key={identity}>
      <SessionRoutes />
    </ToastProvider>
  );
}

function SessionRoutes() {
  const { session, restoreSession, updateSessionUser, foregroundRevision } = useAuth();
  const { user } = session;
  const showToast = useToast();

useEffect(() => {
  if (session.authNotice) {
    showToast(session.authNotice);
  }
}, [session.authNotice, showToast]);
  const location = useLocation();
  const refreshKey = `${location.key}:${foregroundRevision}`;
  const sessionDestination = user ? signedInPath(user) : session.afterLogout ? "/" : "/login";

  const showsRelationships = [
    "/connections",
    "/connections/:personId",
    "/discover",
    "/discover/:personId",
  ].some((path) => matchPath(path, location.pathname));
  const showsMyEvents = matchPath("/my-events", location.pathname);
  const userId = user?.profileComplete ? user.id : null;
  const relationships = useRelationships(showsRelationships ? userId : null, refreshKey, location.key);
  const myEvents = useApiData(showsMyEvents ? userId : null, loadMyEvents, refreshKey);
  const eventCancellations = useEventCancellations();

  return (
    <Routes>
      <Route
        path="/"
        element={
          <SessionBoundary session={session} onRetry={restoreSession}>
            {user || session.message ? <Navigate to={sessionDestination} replace /> : <Welcome />}
          </SessionBoundary>
        }
      />

      <Route path="/login" element={user ? <Navigate to={sessionDestination} replace /> : <Login />} />
      <Route path="/register" element={user ? <Navigate to={sessionDestination} replace /> : <Register />} />

      <Route
        element={
          <SessionBoundary session={session} onRetry={restoreSession}>
            {user && !user.profileComplete ? (
              <Outlet />
            ) : (
              <Navigate to={user?.profileComplete ? "/profile" : sessionDestination} replace />
            )}
          </SessionBoundary>
        }
      >
        <Route
          path="/select-interests"
          element={<SelectInterests user={user} onUserChange={updateSessionUser} />}
        />
        <Route
          path="/setup-profile"
          element={<SetupProfile user={user} onUserChange={updateSessionUser} />}
        />
      </Route>

      <Route
        element={
          <SessionBoundary session={session} onRetry={restoreSession}>
            {user?.profileComplete ? (
              <Layout>
                <Outlet />
              </Layout>
            ) : (
              <Navigate to={sessionDestination} replace />
            )}
          </SessionBoundary>
        }
      >
        <Route
          path="/profile"
          element={<Profile userId={userId} refreshKey={refreshKey} />}
        />
        <Route path="/edit-profile" element={<EditProfile />} />
        <Route path="/create-event" element={<CreateEvent />} />
        <Route
          path="/my-events"
          element={
            <MyEvents
              events={myEvents.data}
              currentUser={user}
              loading={myEvents.loading}
              refreshing={myEvents.refreshing}
              error={myEvents.error}
              onChange={myEvents.invalidate}
              eventCancellations={eventCancellations}
            />
          }
        />
        <Route
          path="/discover"
          element={
            <DiscoverPeople refreshKey={refreshKey} userId={userId} relationships={relationships} currentUserInterests={user?.interests ?? []} />
          }
        />
        <Route
          path="/discover/:personId"
          element={
            <PersonProfile currentUser={user} relationships={relationships} refreshKey={refreshKey} />
          }
        />
        <Route
          path="/connections"
          element={<Connections userId={userId} relationships={relationships} refreshKey={refreshKey} />}
        />
        <Route
          path="/connections/:personId"
          element={
            <PersonProfile
              currentUser={user}
              relationships={relationships}
              refreshKey={refreshKey}
              fromConnections
            />
          }
        />
        <Route
          path="/events"
          element={<Explore refreshKey={refreshKey} userId={userId} />}
        />
        <Route
          path="/events/:eventId"
          element={<EventPage key={location.pathname} currentUser={user} refreshKey={refreshKey} eventCancellations={eventCancellations} />}
        />
        <Route
          path="/events/:eventId/edit"
          element={<EditEvent key={location.pathname} userId={userId} />}
        />
      </Route>
      <Route
        path="*"
        element={
          <SessionBoundary session={session} onRetry={restoreSession}>
            {session.message ? <Navigate to={sessionDestination} replace /> : <PageNotFound user={user} />}
          </SessionBoundary>
        }
      />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
