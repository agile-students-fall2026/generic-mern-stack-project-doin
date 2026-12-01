export function isEventOrganizer(event, userId) {
    if (!event || !event.organizerId || !userId) {
        return false;
    }

    return String(event.organizerId) === String(userId);
}
