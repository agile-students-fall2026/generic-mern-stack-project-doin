import mongoose from "mongoose";
import { normalizeEventImage } from "../shared/eventFields.js";
import { normalizeTimeZone } from "../shared/timeZones.js";

const eventCategories = [
    "Art",
    "Food",
    "Games",
    "Music",
    "Social",
    "Sports",
];

function validDate(date) {
    if (
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
        return false;
    }

    const parsed = new Date(`${date}T00:00:00Z`);

    return (
        !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().slice(0, 10) === date
    );
}

function validTime(time) {
    return (
        typeof time === "string" &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    );
}

const eventSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
        trim: true,
    },

    description: {
        type: String,
        required: true,
        trim: true,
    },

    date: {
        type: String,
        required: true,
        validate: validDate,
    },

    startTime: {
        type: String,
        required: true,
        validate: validTime,
    },

    endTime: {
        type: String,
        required: true,
        validate: {
            validator: function (value) {
                return (
                    validTime(this.startTime) &&
                    validTime(value) &&
                    value > this.startTime
                );
            },
            message: "End time must be after start time.",
        },
    },

    timezone: {
        type: String,
        default: "America/New_York",
        required: true,
        set: (value) => normalizeTimeZone(value) ?? value,
        validate: (value) => normalizeTimeZone(value) !== null,
    },

    location: {
        type: String,
        required: true,
        trim: true,
    },

    category: {
        type: String,
        required: true,
        enum: eventCategories,
    },

    imageUrl: {
        type: String,
        default: "/static/images/event-default.svg",
        required: true,
        set: (value) => normalizeEventImage(value) ?? value,
        validate: (value) => normalizeEventImage(value) !== null,
    },

    organizerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },

    attendeeIds: {
        type: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
                required: true,
            },
        ],
        default: [],
        required: true,
        validate: {
            validator: function (ids) {
                return (
                    Array.isArray(ids) &&
                    new Set(ids.map(String)).size === ids.length
                );
            },
            message: "Attendee IDs cannot be duplicated.",
        },
    },

    capacity: {
        type: Number,
        default: 20,
        required: true,
        min: 1,
        validate: {
            validator: Number.isInteger,
            message: "Capacity must be a positive integer.",
        },
    },

    status: {
        type: String,
        enum: ["active", "cancelled"],
        default: "active",
        required: true,
    },
});

eventSchema.pre("validate", function () {
    if (!Array.isArray(this.attendeeIds)) return;

    const guests = this.attendeeIds.filter(
        (id) => String(id) !== String(this.organizerId)
    );

    if (guests.length > this.capacity) {
        this.invalidate(
            "capacity",
            "Capacity cannot be less than the number of attendees."
        );
    }
});

eventSchema.index({ status: 1, date: 1 });
eventSchema.index({ status: 1, category: 1, date: 1 });
eventSchema.index({ organizerId: 1 });
eventSchema.index({ attendeeIds: 1 });

const Event = mongoose.model("Event", eventSchema);

export default Event;