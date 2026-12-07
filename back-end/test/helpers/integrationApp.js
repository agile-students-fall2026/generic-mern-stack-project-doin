import { createApp } from "../../src/app.js";
import { validateConfig } from "../../src/config.js";
import { getTestDatabaseConfig } from "./database.js";

export function createIntegrationApp(options = {}) {
  getTestDatabaseConfig();

  const config = validateConfig(process.env);

  return createApp({
    ...options,
    config,
  });
}