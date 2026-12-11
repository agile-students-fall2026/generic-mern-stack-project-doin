import { METHODS } from "node:http";
import mongoose from "mongoose";

const apiAreaPattern = /^\/api(?=\/|$)(?:\/(auth|connections|events|health|interests|profiles|users)(?=\/|$))?/i;

function logApiError(error, req, status, headersSent) {
  try {
    const match = apiAreaPattern.exec(req.path);
    if (!match) return;

    const databaseError = error instanceof mongoose.mongo.MongoError || error instanceof mongoose.Error;
    console.error(JSON.stringify({
      event: "api_error",
      timestamp: new Date().toISOString(),
      method: METHODS.includes(req.method) ? req.method : "UNKNOWN",
      area: match[1]?.toLowerCase() ?? "api",
      route: typeof req.route?.path === "string" ? req.route.path : null,
      status,
      classification: databaseError ? "database_error" : "unexpected_error",
      headersSent,
    }));
  } catch {
    // Logging is best effort. The API response must still be handled.
  }
}

export function notFound(_req, res) {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: "The requested resource was not found." },
  });
}

// Express recognizes error middleware by its four arguments. Keep this last.
export function errorHandler(error, req, res, _next) {
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
    ? error.status
    : 500;

  if (status >= 500 && req.app.locals.authConfig?.nodeEnv === "production") {
    logApiError(error, req, status, res.headersSent);
  }

  if (res.headersSent) {
    // Express's default handler would log the original error before closing the connection.
    if (!res.writableEnded) res.destroy();
    return;
  }

  const responses = {
    400: { code: "BAD_REQUEST", message: "The request could not be processed." },
    404: { code: "NOT_FOUND", message: "The requested resource was not found." },
    413: { code: "PAYLOAD_TOO_LARGE", message: "The request body is too large." },
    415: { code: "UNSUPPORTED_MEDIA_TYPE", message: "The request body encoding is not supported." },
  };
  const response = status === 400 && error.type === "entity.parse.failed"
    ? { code: "INVALID_JSON", message: "The request body must contain valid JSON." }
    : responses[status] ?? (status >= 500
      ? { code: "INTERNAL_SERVER_ERROR", message: "An unexpected server error occurred." }
      : { code: "REQUEST_ERROR", message: "The request could not be processed." });

  // Do not send parser details, filesystem paths, or stack traces to clients.
  res.status(status).json({ error: response });
}
