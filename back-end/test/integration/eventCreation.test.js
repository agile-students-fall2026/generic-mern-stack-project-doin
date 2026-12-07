import { expect } from "chai";
import request from "supertest";
import Event from "../../src/models/Event.js";
import Session from "../../src/models/Session.js";
import { authenticateRequest, createTestSession } from "../helpers/auth.js";
import {
  clearTestDatabase,
  connectTestDatabase,
  disconnectTestDatabase,
} from "../helpers/database.js";
import { createAuthenticatedTestUser } from "../helpers/fixtures.js";
import { createIntegrationApp } from "../helpers/integrationApp.js";
describe("[Elize] Event Creation API #105", function () {
  this.timeout(30000);

  let app;
  let user;
  let session;

  before(async () => {
    await connectTestDatabase();
    app = createIntegrationApp();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    user = await createAuthenticatedTestUser();
    session = await createTestSession(Session, user.id);
  });

  after(async () => {
    await disconnectTestDatabase();
  });

  const validEvent = {
    title: "Coffee Meetup",
    description: "Meet new friends.",
    date: "2026-12-05",
    startTime: "14:00",
    endTime: "16:00",
    location: "Manhattan",
    category: "Social",
    capacity: 10,
  };

  const createEvent = (data) =>
  authenticateRequest(
    request(app).post("/api/events"),
    session
  ).send(data);

  it("creates an event and returns 201", async () => {
    const response = await createEvent(validEvent);

    expect(response.status).to.equal(201);
    expect(response.body.title).to.equal("Coffee Meetup");
    expect(response.body.organizerId).to.equal(user.id);
    expect(response.body.status).to.equal("active");
    expect(response.body.attendeeIds).to.deep.equal([]);
  });

  it("generates a unique ID for each event", async () => {
    const first = await createEvent(validEvent);
    const second = await createEvent(validEvent);

    expect(first.status).to.equal(201);
    expect(second.status).to.equal(201);
    expect(first.body.id).to.not.equal(second.body.id);
  });

    it("saves created events in MongoDB", async () => {
    const response = await createEvent(validEvent);

    expect(response.status).to.equal(201);

    const savedEvent = await Event.findById(response.body.id);

    expect(savedEvent).to.not.equal(null);
    expect(savedEvent.title).to.equal(response.body.title);
    expect(savedEvent.organizerId).to.equal(user.id);
    expect(savedEvent.status).to.equal("active");
    expect(savedEvent.attendeeIds).to.deep.equal([]);
  });

  it("requires a verified JWT session", async () => {
    const response = await request(app)
      .post("/api/events")
      .set("Origin", process.env.APP_ALLOWED_ORIGINS.split(",")[0].trim())
      .send(validEvent);

    expect(response.status).to.equal(401);
  });

  it("uses the logged-in user as the organizer", async () => {
    const response = await createEvent({
      ...validEvent,
      organizerId: "user-jordan",
    });

    expect(response.status).to.equal(201);
    expect(response.body.organizerId).to.equal(user.id);
  });

  it("rejects missing required fields", async () => {
    const response = await createEvent({
      title: "Incomplete Event",
    });

    expect(response.status).to.equal(400);
  });

  it("rejects impossible dates", async () => {
    const response = await createEvent({
      ...validEvent,
      date: "2026-02-30",
    });

    expect(response.status).to.equal(400);
  });

  it("rejects invalid event times", async () => {
    const response = await createEvent({
      ...validEvent,
      startTime: "18:00",
      endTime: "14:00",
    });

    expect(response.status).to.equal(400);
  });

  it("rejects invalid timezones", async () => {
    const response = await createEvent({
      ...validEvent,
      timezone: "Invalid/Timezone",
    });

    expect(response.status).to.equal(400);
  });

  it("normalizes category aliases", async () => {
    const gaming = await createEvent({
      ...validEvent,
      category: "Gaming",
    });

    const arts = await createEvent({
      ...validEvent,
      category: "Arts",
    });

    expect(gaming.status).to.equal(201);
    expect(gaming.body.category).to.equal("Games");
    expect(arts.status).to.equal(201);
    expect(arts.body.category).to.equal("Art");
  });

  it("preserves a submitted image URL", async () => {
    const imageUrl = "https://example.com/event.png";

    const response = await createEvent({
      ...validEvent,
      imageUrl,
    });

    expect(response.status).to.equal(201);
    expect(response.body.imageUrl).to.equal(imageUrl);
  });



  it("rejects malformed web image URLs", async () => {
    const response = await createEvent({
      ...validEvent,
      imageUrl: "https:fixture.example/photo.png",
    });

    expect(response.status).to.equal(400);
    expect(response.body.error.code).to.equal("VALIDATION_ERROR");
  });

  it("rejects invalid local image paths", async () => {
    const response = await createEvent({
      ...validEvent,
      imageUrl: "/static/images/..",
    });

    expect(response.status).to.equal(400);
    expect(response.body.error.code).to.equal("VALIDATION_ERROR");
  });

    it("uses default values when optional fields are omitted", async () => {
    const { capacity, ...data } = validEvent;
    const response = await createEvent(data);

    expect(response.status).to.equal(201);
    expect(response.body.capacity).to.equal(20);
    expect(response.body.timezone).to.equal("America/New_York");
    expect(response.body.status).to.equal("active");
    expect(response.body.attendeeIds).to.deep.equal([]);
  });

  it("rejects invalid capacity values", async () => {
    for (const capacity of [0, -1, 2.5]) {
      const response = await createEvent({
        ...validEvent,
        capacity,
      });

      expect(response.status).to.equal(400);
    }
  });

  it("rejects invalid categories without creating an event", async () => {
    const count = await Event.countDocuments();

    const response = await createEvent({
      ...validEvent,
      category: "InvalidCategory",
    });

    expect(response.status).to.equal(400);
    expect(await Event.countDocuments()).to.equal(count);
  });
  });

