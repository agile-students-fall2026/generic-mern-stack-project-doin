import { loadConfig } from "./config.js";
import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./db/connection.js";
import ConnectionRequest from "./models/ConnectionRequest.js";
import User from "./models/User.js";

const config = loadConfig();
const knownListenErrors = new Set(["EACCES", "EADDRINUSE", "EADDRNOTAVAIL"]);

// The routes read and write through the Mongoose models, so the server
// connects to MongoDB before it starts listening. A failed connection
// stops startup with a clear error instead of serving requests that
// cannot reach the database.
let startupFailure = "Database connection failed";
try {
  await connectDatabase(config.mongoUri);
  // Registration relies on the unique email index being ready before accepting requests.
  startupFailure = "User indexes failed to initialize";
  await User.init();
  startupFailure = "ConnectionRequest indexes failed to initialize";
  await ConnectionRequest.init();
} catch {
  console.error("Unable to start Doin:", startupFailure);
  process.exit(1);
}

// Express 5 hands a failed bind to this callback as an error, so the
// error is handled before anything logs a successful start. A failed
// bind closes the database connection again on the way out.
const server = createApp({ config }).listen({ port: config.port, host: config.host }, async (error) => {
  if (error) {
    const code = knownListenErrors.has(error.code) ? error.code : "HTTP_LISTEN_FAILED";
    console.error("Unable to start Doin:", code);
    return disconnectAndExit(1);
  }
  console.log(`Doin API listening on port ${server.address().port}`);
});

async function disconnectAndExit(exitCode) {
  try {
    await disconnectDatabase();
  } catch {
    // A piped stderr can buffer the last line, but a blocked reader must not hold up exit.
    await new Promise((resolve) => {
      const deadline = setTimeout(resolve, 1000);
      const finish = () => {
        clearTimeout(deadline);
        resolve();
      };
      process.stderr.once("error", finish);
      process.stderr.write("Unable to shut down Doin: Database disconnect failed.\n", finish);
    });
    exitCode = 1;
  }
  process.exit(exitCode);
}

// Shutdown waits for the HTTP server to finish closing before the
// database connection is disconnected.
async function shutDown() {
  await new Promise((resolve) => server.close(resolve));
  await disconnectAndExit(0);
}

process.on("SIGINT", shutDown);
process.on("SIGTERM", shutDown);
