import { randomUUID } from "node:crypto";
import { assertTestConnection } from "./database.js";

export function getTestAuthConfig() {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Test authentication requires NODE_ENV=test");
  }

  const secret = process.env.JWT_TEST_SECRET;

  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
    throw new Error("JWT_TEST_SECRET must contain 64 hexadecimal characters");
  }

  return {
    secret: Buffer.from(secret, "hex"),
    issuer: "doin-api",
    audience: "doin-web",
    cookieName: "doin_session",
    lifetime: 604800,
  };
}
export async function createTestSession(Session, userId) {
  assertTestConnection(Session.db);
  const config = getTestAuthConfig();
  const { default: jwt } = await import("jsonwebtoken");

  const sessionId = randomUUID();
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = issuedAt + config.lifetime;

  const token = jwt.sign(
    {
      sub: userId,
      jti: sessionId,
      iss: config.issuer,
      aud: config.audience,
      iat: issuedAt,
      exp: expiresAt,
    },
    config.secret,
    { algorithm: "HS256" }
  );

  await Session.create({
    _id: sessionId,
    userId,
    createdAt: new Date(issuedAt * 1000),
    expiresAt: new Date(expiresAt * 1000),
    revokedAt: null,
  });

  return {
    token,
    sessionId,
    cookie: `${config.cookieName}=${token}`,
  };
}
export function authenticateRequest(request, session) {
  const origin = process.env.TEST_APP_ORIGIN;

  if (!origin) {
    throw new Error("TEST_APP_ORIGIN is required");
  }

  return request
    .set("Cookie", session.cookie)
    .set("Origin", origin);
}