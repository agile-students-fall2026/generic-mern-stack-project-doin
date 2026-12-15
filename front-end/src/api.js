
const apiUrl = "/api";
const sessionErrorCodes = new Set(["AUTH_REQUIRED", "TOKEN_EXPIRED", "SESSION_REVOKED", "INVALID_TOKEN"]);
let authGeneration = 0;
let sessionFailureHandler;

export function isSessionError(error) {
  return error.status === 401 && sessionErrorCodes.has(error.code);
}

export function advanceAuthGeneration() {
  authGeneration += 1;
}

export function listenForSessionFailures(handler) {
  sessionFailureHandler = handler;
  return () => {
    if (sessionFailureHandler === handler) {
      sessionFailureHandler = undefined;
      advanceAuthGeneration();
    }
  };
}


async function request(path, { notifySessionFailure = true, ...options } = {}) {
  const generation = authGeneration;
  const headers = new Headers(options.headers);

  const method = (options.method ?? "GET").toUpperCase();
  const isRead = method === "GET" || method === "HEAD";

  const uncertainMessage =
    "Check whether the action completed before trying again.";

  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  let response;

  try {
    response = await fetch(apiUrl + path, {
      ...options,
      headers,
      credentials: "same-origin"
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;

    throw new Error(
      isRead
        ? "Couldn't reach Doin. Check your connection and try again."
        : `Couldn't confirm whether the request succeeded. ${uncertainMessage}`,
      { cause: error }
    );
  }

  if (response.status === 204) return null;

  const data = await response.json().catch((error) => {
    if (options.signal?.aborted) throw error;
    return null;
  });

  if (!response.ok || data === null) {
    let message =
      data?.error?.message ??
      "Something went wrong. Please try again.";

    if (!isRead && (response.status >= 500 || response.ok)) {
      message = data?.error?.message ??
        "Couldn't confirm whether the request succeeded.";

      message += ` ${uncertainMessage}`;
    }

    const error = new Error(message);

    error.status = response.status;
    error.code = data?.error?.code;

    if (
      notifySessionFailure &&
      generation === authGeneration &&
      !options.signal?.aborted &&
      isSessionError(error)
    ) {
      sessionFailureHandler?.(error);
    }

    throw error;
  }

  return data;
}





//
// AUTHENTICATION AND ONBOARDING API
//

export function registerAccount(fields, signal) {
  return request("/auth/register", {
    method: "POST",
    body: JSON.stringify(fields),
    signal,
    notifySessionFailure: false,
  });
}

export function logIn(credentials, signal) {
  return request("/auth/login", {
    method: "POST",
    body: JSON.stringify(credentials),
    signal,
    notifySessionFailure: false,
  });
}

export function getMyUser(signal) {
  return request("/users/me", { signal, notifySessionFailure: false });
}

export function logOut() {
  return request("/auth/logout", { method: "POST", notifySessionFailure: false });
}

export function getInterests(signal) {
  return request("/interests", { signal, notifySessionFailure: false });
}

export function saveInterests(userId, interests, signal) {
  return request(`/users/${encodeURIComponent(userId)}/interests`, {
    method: "POST",
    body: JSON.stringify({ interests }),
    signal,
  });
}

export function setupProfile(fields, signal) {
  return request("/profiles", {
    method: "POST",
    body: JSON.stringify(fields),
    signal,
  });
}

//
// PROFILE AND PEOPLE DISCOVERY API
//

// Discover people (#99), with search and interest filtering (#100).
export function getPeople(search, interest, signal) {
  const parts = [];
  if (search.trim()) {
    parts.push(`search=${encodeURIComponent(search.trim())}`);
  }
  if (interest && interest !== "All") {
    parts.push(`interest=${encodeURIComponent(interest)}`);
  }
  const query = parts.length > 0 ? `?${parts.join("&")}` : "";
  return request(`/users${query}`, { signal });
}

// Profile update (#98). Only the owner can update their own profile.
export function updateProfile(userId, fields, signal) {
  return request(`/users/${userId}`, {
    method: "PATCH",
    body: JSON.stringify(fields),
    signal,
  });
}

export function getUserById(userId, signal) {
  return request(`/users/${encodeURIComponent(userId)}`, {
    signal,
  });
}

export function getUsers(signal) {
  return request("/users", { signal });
}

//
// EVENTS API
//

export function getEvents(signal) {
  return request("/events", { signal });
}

export function getEvent(eventId, signal) {
  return request(`/events/${encodeURIComponent(eventId)}`, { signal });
}

export function getEventCategories(signal) {
  return request("/events/categories", { signal, notifySessionFailure: false });
}

export function getTimeZones(signal) {
  return request("/events/timezones", { signal, notifySessionFailure: false });
}

export function searchEvents(filters = {}, signal) {
  const params = new URLSearchParams();

  for (const key of ["search", "category", "location", "date"]) {
    const value = filters[key];

    if (typeof value === "string" && value.trim()) {
      params.set(key, value.trim());
    }
  }

  const query = params.toString();

  return request(`/events${query ? `?${query}` : ""}`, {
    signal,
  });
}

export function createEvent(fields, signal) {
  return request("/events", {
    method: "POST",
    body: JSON.stringify(fields),
    signal,
  });
}

export function updateEvent(eventId, fields, signal) {
  return request(`/events/${encodeURIComponent(eventId)}`, {
    method: "PATCH",
    body: JSON.stringify(fields),
    signal,
  });
}

export function cancelEvent(eventId, signal) {
  return request(`/events/${encodeURIComponent(eventId)}`, {
    method: "DELETE",
    signal,
  });
}

//
// RSVP AND MY EVENTS API
//

export function joinEvent(eventId, signal) {
  return request(`/events/${encodeURIComponent(eventId)}/rsvp`, {
    method: "POST",
    signal,
  });
}

export function leaveEvent(eventId, signal) {
  return request(`/events/${encodeURIComponent(eventId)}/rsvp`, {
    method: "DELETE",
    signal,
  });
}

export function getUserEvents(userId, type, signal) {
  const filter = type ? `?type=${encodeURIComponent(type)}` : "";

  return request(
    `/users/${encodeURIComponent(userId)}/events${filter}`,
    { signal },
  );
}

//
// CONNECTIONS API
//

export function sendConnectionRequest(recipientId, signal) {
  return request("/connections/requests", {
    method: "POST",
    body: JSON.stringify({ recipientId }),
    signal,
  });
}

export function getConnectionRequests(userId, signal) {
  return request(
    `/users/${encodeURIComponent(userId)}/connection-requests`,
    { signal },
  );
}

export function updateConnectionRequest(requestId, status, signal) {
  return request(
    `/connections/requests/${encodeURIComponent(requestId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
      signal,
    },
  );
}

export function getConnections(userId, signal) {
  return request(
    `/users/${encodeURIComponent(userId)}/connections`,
    { signal },
  );
}


export function disconnectUser(userId, personId, signal) {
  return request(`/users/${encodeURIComponent(userId)}/connections/${encodeURIComponent(personId)}`, {
    method: "DELETE",
    signal,
  });
}
