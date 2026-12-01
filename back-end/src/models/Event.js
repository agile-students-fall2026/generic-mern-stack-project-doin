
import mongoose from "mongoose";
const eventCategories = [
    "Art",
    "Food",
    "Games",
    "Music",
    "Social",
    "Sports",
];

function validDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;

    const parsed = new Date(`${date}T00:00:00Z`);

    return (
        !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().slice(0, 10) === date
    );
}

function validTime(time) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function validTimezone(timezone) {
    if (typeof timezone !== "string" || !timezone.trim()) {
        return false;
    }

    try {
        new Intl.DateTimeFormat("en-US", {
            timeZone: timezone,
        });
        return true;
    } catch {
        return false;
    }
}

function validImageUrl(image) {
    if (typeof image !== "string" || !image.trim()) {
        return false;
    }

    const validLocalImage =
        /^\/static\/images\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(image) &&
        !image.includes("..");

    if (validLocalImage) return true;

    if (!/^https?:\/\//i.test(image)) return false;

    try {
        const parsed = new URL(image);

        return (
            ["http:", "https:"].includes(parsed.protocol) &&
            Boolean(parsed.hostname) &&
            !parsed.username &&
            !parsed.password
        );
    } catch {
        return false;
    }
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
                return validTime(value) && value > this.startTime;
            },
            message: "End time must be after start time.",
        },
    },

    timezone: {
        type: String,
        default: "America/New_York",
        required: true,
        validate: validTimezone,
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
        validate: validImageUrl,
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
        validate: {
            validator: function (ids) {
                return new Set(ids.map(String)).size === ids.length;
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
    if (
        Array.isArray(this.attendeeIds) &&
        this.attendeeIds.length > this.capacity
    ) {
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