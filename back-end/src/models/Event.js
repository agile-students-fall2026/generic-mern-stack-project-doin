import mongoose from "mongoose";

import {
    eventCategories,
    validCapacity,
    validDate,
    validImageUrl,
    validTime,
    validTimeRange,
    validTimezone,
} from "../shared/eventValidation.js";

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
                return validTimeRange(this.startTime, value);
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
            validator: validCapacity,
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