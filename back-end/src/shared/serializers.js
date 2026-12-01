export function serializePublicUser(user) {
  const { id, name, username, bio, location, imageUrl, interests, profileComplete } = user;
  return { id, name, username, bio, location, imageUrl, interests, profileComplete };
}

export function serializeEvent(event) {
    return {
        id: String(event._id ?? event.id),
        title: event.title,
        description: event.description,
        date: event.date,
        startTime: event.startTime,
        endTime: event.endTime,
        timezone: event.timezone,
        location: event.location,
        category: event.category,
        imageUrl: event.imageUrl,
        organizerId: String(event.organizerId),
        attendeeIds: event.attendeeIds.map(String),
        capacity: event.capacity,
        status: event.status,
    };
}