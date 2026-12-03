import { expect } from "chai";
import {
  getTestAuthConfig,
  authenticateRequest,
} from "./helpers/auth.js";

describe("[Maurice] Authentication Helpers", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    process.env.JWT_TEST_SECRET = "a".repeat(64);
    process.env.TEST_APP_ORIGIN = "http://localhost:5173";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("rejects authentication outside test mode", () => {
    process.env.NODE_ENV = "development";

    expect(() => getTestAuthConfig())
      .to.throw("Test authentication requires NODE_ENV=test");
  });

  it("rejects a missing JWT secret", () => {
    delete process.env.JWT_TEST_SECRET;

    expect(() => getTestAuthConfig())
      .to.throw("JWT_TEST_SECRET");
  });

  it("rejects an invalid JWT secret", () => {
    process.env.JWT_TEST_SECRET = "invalid-secret";

    expect(() => getTestAuthConfig())
      .to.throw("JWT_TEST_SECRET");
  });

  it("returns valid authentication configuration", () => {
    const config = getTestAuthConfig();

    expect(config.secret).to.deep.equal(
      Buffer.from("a".repeat(64), "hex")
    );

    expect(config.issuer).to.equal("doin-api");
    expect(config.audience).to.equal("doin-web");
    expect(config.cookieName).to.equal("doin_session");
    expect(config.lifetime).to.equal(604800);
  });

  it("attaches the authentication cookie and origin", () => {
    const headers = {};

    const request = {
      set(name, value) {
        headers[name] = value;
        return this;
      },
    };

    const session = {
      cookie: "doin_session=test-token",
    };

    expect(authenticateRequest(request, session))
      .to.equal(request);

    expect(headers.Cookie)
      .to.equal("doin_session=test-token");

    expect(headers.Origin)
      .to.equal("http://localhost:5173");
  });

  it("rejects a missing test origin", () => {
    delete process.env.TEST_APP_ORIGIN;

    expect(() => authenticateRequest({}, {}))
      .to.throw("TEST_APP_ORIGIN is required");
  });
});