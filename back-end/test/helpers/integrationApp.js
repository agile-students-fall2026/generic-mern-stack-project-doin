import mongoose from "mongoose";

import { createApp } from "../../src/app.js";
import { validateConfig } from "../../src/config.js";
import { assertTestConnection } from "./database.js";

export function createIntegrationApp(options = {}) {
  assertTestConnection(mongoose.connection);

  const config = validateConfig(process.env);

  return createApp({
    ...options,
    config,
  });
}