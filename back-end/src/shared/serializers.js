export function serializePublicUser(user) {
    const {
        id = user._id,
        name,
        username,
        bio,
        location,
        imageUrl,
        interests,
        profileComplete,
    } = user;

    return {
        id,
        name,
        username,
        bio,
        location,
        imageUrl,
        interests,
        profileComplete,
    };
}

export function serializeEvent(event) {
    const organizerId = String(event.organizerId);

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
        organizerId,
        attendeeIds: event.attendeeIds
            .map(String)
            .filter((id) => id !== organizerId),
        capacity: event.capacity,
        status: event.status,
    };
}