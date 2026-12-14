import useToast from "../useToast";
import { Link } from "react-router";
import { getUserById } from "../api";
import { useAuth } from "../AuthContext";
import Icon from "../Components/Icon";
import UserProfile from "../Components/UserProfile";
import useApiData from "../useApiData";

export default function Profile({ userId, refreshKey }) {
  const { logout, authPending } = useAuth();
  const showToast = useToast();
  const { data: profile, loading,refreshing, error, invalidate } = useApiData(userId, getUserById, refreshKey);

  async function handleLogout() {
  if (authPending) return;

  try {
    await logout();
  } catch (failure) {
    showToast(
      `Could not confirm logout. ${failure.message}`,
      "error"
    );
  }
}
  const logoutButton = (
    <button
      type="button"
      className={`doin-button ${loading || error ? "doin-button--secondary" : "doin-button--danger-outline"}`}
      onClick={handleLogout}
      aria-busy={authPending}
      disabled={authPending}
    >
      {authPending ? "Logging out…" : "Log Out"}
    </button>
  );
  

  if (loading || error) {
    return (
      <main className="doin-page doin-page--app">
        <h1 className="doin-page-title">My Profile</h1>
        {loading
          ? <p role="status">Loading your profile...</p>
          : <div className="browse-message">
              <p role="alert">{error}</p>
              <button type="button" className="doin-button doin-button--secondary" onClick={invalidate}>Retry profile</button>
            </div>}
        {logoutButton}
        
      </main>
    );
  }

  return (
    <UserProfile
      title="My Profile"
      name={profile.name}
      username={profile.username}
      location={profile.location}
      bio={profile.bio}
      interests={profile.interests ?? []}
      imageUrl={profile.imageUrl}
      stats={profile.stats}
    >
      <Link to="/edit-profile" className="doin-button doin-button--primary">
        <Icon name="edit" /> Edit Profile
      </Link>
      {refreshing && ( <p role="status">Refreshing your profile...</p>)}
      <div className="user-profile-secondary-actions">
        <Link to="/my-events?tab=joined" className="doin-button doin-button--secondary">My Events</Link>
        {logoutButton}
      </div>
      
    </UserProfile>
  );
}
