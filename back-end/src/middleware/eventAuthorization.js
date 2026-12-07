export function isEventOrganizer(event, userId) {
    if (
        !event ||
        typeof event.organizerId !== "string" ||
        typeof userId !== "string" ||
        !event.organizerId.trim() ||
        !userId.trim()
    ) {
        return false;
    }

    return event.organizerId === userId;
}