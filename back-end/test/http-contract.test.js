import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect } from "chai";
import { createTestApp, request } from "./helpers/http.js";
import { mockOnboardingDatabase } from "./helpers/onboardingDb.js";

describe('[Alpartun] HTTP parser, profile atomicity, and static responses', () => {
  let directory;
  let app;

  before(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "doin-http-test-"));
    const clientDirectory = path.join(directory, "client");
    const publicDirectory = path.join(directory, "public");
    await Promise.all([mkdir(clientDirectory), mkdir(publicDirectory)]);
    await Promise.all([
      writeFile(path.join(clientDirectory, "index.html"), "<main>Test SPA</main>"),
      writeFile(path.join(publicDirectory, "avatar.txt"), "Test asset"),
    ]);
    app = createTestApp({ clientDirectory, publicDirectory });
  });

  after(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  const errorBody = (code, message) => ({ error: { code, message } });

  describe("authenticated profile updates", () => {
    let db;
    let client;
    let userId;
    let profilePath;
    let original;
    let stored;

    beforeEach(async () => {
      db = mockOnboardingDatabase();
      client = request(app);
      const { body } = await client.post("/api/auth/register")
        .send({ name: "HTTP Contract", email: "http-contract@example.test", password: "Password1!" }).expect(201);
      userId = body.id;
      profilePath = `/api/users/${userId}`;
      await client.post("/api/profiles").send({ username: "httpcontract", bio: "Original bio" }).expect(200);
      original = (await client.get(profilePath).expect(200)).body;
      stored = structuredClone(db.users.get(userId));
    });

    afterEach(() => db.restore());

    async function expectUnchangedProfile() {
      expect((await client.get(profilePath).expect(200)).body).to.deep.equal(original);
      expect(db.users.get(userId)).to.deep.equal(stored);
    }

    it("returns the standard error for malformed JSON before any profile mutation", async () => {
      const result = await client.patch(profilePath).type("json").send('{"bio":"changed",');
      expect(result.status).to.equal(400);
      expect(result.type).to.equal("application/json");
      expect(result.body).to.deep.equal(errorBody("INVALID_JSON", "The request body must contain valid JSON."));
      await expectUnchangedProfile();
    });

    it("rejects a profile request beyond the unchanged 100 KB JSON limit atomically", async () => {
      const result = await client.patch(profilePath).send({ name: "changed", imageUrl: "A".repeat(103_000) });
      expect(result.status).to.equal(413);
      expect(result.body).to.deep.equal(errorBody("PAYLOAD_TOO_LARGE", "The request body is too large."));
      await expectUnchangedProfile();
    });

    it("rejects nonobject payloads and invalid profile field types without applying other changes", async () => {
      for (const fields of [[], { name: 42 }, { name: "changed", bio: 42 }, { bio: "changed", location: null }]) {
        const result = await client.patch(profilePath).send(fields);
        expect(result.status).to.equal(400);
        expect(result.body.error.code).to.equal("VALIDATION_ERROR");
        await expectUnchangedProfile();
      }
    });
  });

  it("serves existing static assets and HTML deep links", async () => {
    const client = request(app);
    await client.get("/static/avatar.txt").expect(200, "Test asset");
    await client.get("/events/example").accept("html").expect(200, "<main>Test SPA</main>");
    await client.get("/unknown-client-page").accept("html").expect(200, "<main>Test SPA</main>");
  });

  it("keeps missing API and static assets as JSON 404s, including when HTML is accepted", async () => {
    const client = request(app);
    for (const url of ["/api/unknown", "/static/missing.txt", "/assets/missing.js"]) {
      const result = await client.get(url).accept("html");
      expect(result.status).to.equal(404);
      expect(result.type).to.equal("application/json");
      expect(result.body).to.deep.equal(errorBody("NOT_FOUND", "The requested resource was not found."));
    }
    await client.get("/unknown-client-page").accept("json").expect(404);
  });
});
