import { expect } from "chai";
import { readFileSync } from "node:fs";
import request from "supertest";
import Event from "../../src/models/Event.js";
import Session from "../../src/models/Session.js";
import {
    authenticateRequest,
    createTestSession,
} from "../helpers/auth.js";

import {
    clearTestDatabase,
    connectTestDatabase,
    disconnectTestDatabase,
} from "../helpers/database.js";

import {
    createAuthenticatedTestUser,
} from "../helpers/fixtures.js";

import { createIntegrationApp } from "../helpers/integrationApp.js";

describe("[Alpartun] [Elize] MongoDB Event Contracts #181", function () {
    this.timeout(30000);

    let app;
    let host;
    let firstGuest;
    let hostSession;
    let guestSession;

    before(async () => {
        await connectTestDatabase();
        app = createIntegrationApp();
    });

    beforeEach(async () => {
        await clearTestDatabase();

        host = await createAuthenticatedTestUser();
        firstGuest = await createAuthenticatedTestUser();

        hostSession = await createTestSession(Session, host.id);
        guestSession = await createTestSession(Session, firstGuest.id);
    });

    after(async () => {
        await disconnectTestDatabase();
    });

    function api(method, path, session = hostSession) {
        return authenticateRequest(
            request(app)[method](path),
            session
        );
    }

    const fixture = {
        title: "Printmaking workshop",
        description: "Learn printmaking.",
        date: "2030-06-10",
        startTime: "13:00",
        endTime: "14:00",
        category: "Art",
        location: "Queens",
    };

    it("canonicalizes aliases without converting the calendar date or wall clock", async () => {
        const { body } = await api("post", "/api/events")
            .send({ ...fixture, timezone: "Turkey" })
            .expect(201);

        expect(body).to.include({
            timezone: "Europe/Istanbul",
            date: fixture.date,
            startTime: fixture.startTime,
        });

        const edited = await api("patch", `/api/events/${body.id}`)
            .send({ timezone: "asia/calcutta" })
            .expect(200);

        expect(edited.body).to.include({
            timezone: "Asia/Kolkata",
            endTime: fixture.endTime,
        });

        await api("patch", `/api/events/${body.id}`)
            .send({ timezone: "+02:00" })
            .expect(400);
    });
    it("allows capacity increases and reductions down to the current guest count", async () => {
        const created = await api("post", "/api/events")
            .send({ ...fixture, capacity: 10 })
            .expect(201);

        const event = await Event.findById(created.body.id);
        event.attendeeIds = [firstGuest.id];
        await event.save();

        const path = `/api/events/${created.body.id}`;

        const increased = await api("patch", path)
            .send({ capacity: 30 })
            .expect(200);

        expect(increased.body.capacity).to.equal(30);

        const lowered = await api("patch", path)
            .send({ capacity: 1 })
            .expect(200);

        expect(lowered.body.capacity).to.equal(1);

        const saved = await Event.findById(created.body.id);

        expect(saved.capacity).to.equal(1);
        expect(saved.attendeeIds).to.deep.equal([firstGuest.id]);
    });

    it("atomically rejects capacity below current guests and invalid capacity values", async () => {
        const secondGuest = await createAuthenticatedTestUser();

        const created = await api("post", "/api/events")
            .send({ ...fixture, capacity: 10 })
            .expect(201);

        const event = await Event.findById(created.body.id);
        event.attendeeIds = [firstGuest.id, secondGuest.id];
        await event.save();

        const path = `/api/events/${created.body.id}`;
        const before = await Event.findById(created.body.id).lean();

        const { body } = await api("patch", path)
            .send({ title: "Discard", capacity: 1 })
            .expect(409);

        expect(body.error.code).to.equal("CAPACITY_BELOW_GUEST_COUNT");

        for (const capacity of [0, 1.5, "4", null]) {
            await api("patch", path)
                .send({ capacity })
                .expect(400);
        }

        const after = await Event.findById(created.body.id).lean();

        expect(after).to.deep.equal(before);
    });
    it("accepts, replaces, and clears event images with an existing default URL", async () => {
        const photo =
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf7sAAAAASUVORK5CYII=";

        const created = await api("post", "/api/events")
            .send({ ...fixture, imageUrl: photo })
            .expect(201);

        const path = `/api/events/${created.body.id}`;

        expect(created.body.imageUrl).to.equal(photo);

        const images = JSON.parse(
            readFileSync(
                new URL("../fixtures/profile-images.json", import.meta.url)
            )
        );

        const png = Object.values(images).find(
            (value) =>
                typeof value === "string" &&
                value.startsWith("data:image/png;")
        );

        const replacement = png ?? "https://example.com/event.png";

        const edited = await api("patch", path)
            .send({ imageUrl: replacement })
            .expect(200);

        expect(edited.body.imageUrl).to.equal(replacement);

        const cleared = await api("patch", path)
            .send({ imageUrl: "" })
            .expect(200);

        expect(cleared.body.imageUrl).to.equal(
            "/static/images/event-default.svg"
        );

        const saved = await Event.findById(created.body.id);

        expect(saved.imageUrl).to.equal(
            "/static/images/event-default.svg"
        );
    });

    it("rejects invalid and oversized images atomically and applies organizer authorization", async () => {
        const created = await api("post", "/api/events")
            .send(fixture)
            .expect(201);

        const path = `/api/events/${created.body.id}`;
        const before = await Event.findById(created.body.id).lean();

        for (const imageUrl of [
            null,
            "data:image/png;base64,ZHVtbXk=",
            "/static/images/../secret.png",
            "https://example.com/" + "a".repeat(98304),
        ]) {
            await api("patch", path)
                .send({ imageUrl, title: "Discard" })
                .expect(400);
        }

        await api("patch", path, guestSession)
            .send({
                imageUrl: "https://example.com/event.png",
                capacity: 3,
            })
            .expect(403);

        await api("post", "/api/events")
            .send({
                ...fixture,
                imageUrl: "data:image/png;base64,d29yZA==",
            })
            .expect(400);

        const after = await Event.findById(created.body.id).lean();

        expect(after).to.deep.equal(before);
        expect(await Event.countDocuments()).to.equal(1);
    });
        it("blocks host RSVP and leave while legacy host entries never occupy a guest place", async () => {
        const created = await api("post", "/api/events")
            .send({ ...fixture, capacity: 1 })
            .expect(201);

        const path = `/api/events/${created.body.id}`;

        // Simulate legacy organizer attendance in the isolated test database.
        await Event.collection.updateOne(
            { _id: created.body.id },
            { $set: { attendeeIds: [host.id] } }
        );

        for (const method of ["post", "delete"]) {
            const { body } = await api(method, `${path}/rsvp`)
                .expect(403);

            expect(body.error.code).to.equal(
                "ORGANIZER_CANNOT_RSVP"
            );
        }

        const details = await api("get", path).expect(200);
        expect(details.body.attendeeIds).to.deep.equal([]);

        const discovery = await api("get", "/api/events")
            .expect(200);

        const listed = discovery.body.find(
            (event) => event.id === created.body.id
        );

        expect(listed).to.exist;
        expect(listed.attendeeIds).to.deep.equal([]);

        const joinedEvents = await api(
            "get",
            `/api/users/${host.id}/events?type=joined`
        ).expect(200);

        expect(joinedEvents.body).to.deep.equal([]);

        const joined = await api(
            "post",
            `${path}/rsvp`,
            guestSession
        ).expect(200);

        expect(joined.body.attendeeIds).to.deep.equal([
            firstGuest.id,
        ]);
    });

    it("prevents overbooking during concurrent capacity editing and RSVP", async () => {
        const secondGuest = await createAuthenticatedTestUser();

        const secondGuestSession = await createTestSession(
            Session,
            secondGuest.id
        );

        const created = await api("post", "/api/events")
            .send({ ...fixture, capacity: 2 })
            .expect(201);

        const path = `/api/events/${created.body.id}`;

        await api("post", `${path}/rsvp`, guestSession)
            .expect(200);

        const [edited, joined] = await Promise.all([
            api("patch", path).send({ capacity: 1 }),
            api("post", `${path}/rsvp`, secondGuestSession),
        ]);

        expect([edited.status, joined.status])
            .to.have.members([200, 409]);

        const saved = await Event.findById(created.body.id).lean();

        expect(saved.attendeeIds).to.include(firstGuest.id);
        expect(saved.attendeeIds.length)
            .to.be.at.most(saved.capacity);

        expect(new Set(saved.attendeeIds).size)
            .to.equal(saved.attendeeIds.length);

        if (edited.status === 200) {
            expect(saved.capacity).to.equal(1);
            expect(saved.attendeeIds).to.deep.equal([
                firstGuest.id,
            ]);
        } else {
            expect(saved.capacity).to.equal(2);
            expect(saved.attendeeIds).to.have.members([
                firstGuest.id,
                secondGuest.id,
            ]);
        }
    });
});