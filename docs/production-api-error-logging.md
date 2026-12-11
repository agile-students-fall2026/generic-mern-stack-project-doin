# Production API error logging

The central Express error handler writes one JSON line to standard error for each unexpected production API failure it receives with a 5xx status. Clients receive the existing structured error response. If response headers have already gone out, the handler closes an unfinished response and leaves completed responses intact.

| Field | Value |
| --- | --- |
| `event` | `api_error` |
| `timestamp` | UTC timestamp in ISO 8601 format |
| `method` | A recognized HTTP method or `UNKNOWN` |
| `area` | A fixed API area such as `auth` or `events`, with `api` as the fallback |
| `route` | The Express route template, such as `/:eventId`, or `null` if unavailable. Read this together with `area`. |
| `status` | The error's HTTP status. When `headersSent` is `true`, the status on the wire can differ. |
| `classification` | `database_error` for recognized MongoDB driver and Mongoose errors, or `unexpected_error` |
| `headersSent` | Whether response headers had already been sent |

The entry excludes raw URLs, query strings, route parameters, headers, request and response bodies, passwords and hashes, cookies and tokens, database connection strings, environment values, signing keys, and raw error messages, stacks, and database details. Expected client errors, including validation failures, incorrect credentials, rejected sessions, forbidden actions, known conflicts, and rate limits, create no `api_error` entries.

Login and registration explicitly return 415 for unsupported content types. The JSON parser returns 415 for unsupported encodings, and other routes apply their existing body validation rules.

Startup and shutdown diagnostics are separate process messages. Database connection and index initialization failures emit fixed messages for the step that failed. HTTP bind failures emit an allowlisted error code or `HTTP_LISTEN_FAILED`. A failed database disconnect allows up to one second for its fixed stderr message to flush before the process exits with status 1.

## systemd and Docker

Use the installed backend service unit name on the Droplet. `doin.service` is an example. The deployed unit must send standard error to the journal, as it does with systemd's default stream settings. [journalctl reference](https://www.freedesktop.org/software/systemd/man/latest/journalctl.html)

```bash
sudo journalctl -u doin.service --since '30 minutes ago' -o cat --grep '"event":"api_error"'
```

In Docker, the same output goes through the container's standard error stream. With a logging driver that supports local reads, use `docker logs --since 30m <backend-container>` or `docker compose logs --since 30m <backend-service>`. [Docker logging reference](https://docs.docker.com/engine/logging/)

## Verification after deployment

1. Confirm that the backend startup message appears in its journal and note the time window for the checks.
2. Send credential-free requests over the approved HTTPS origin. `/api/health` should return 200. `/api/users/me` should return 401 `AUTH_REQUIRED`. An unused API path should return 404 `NOT_FOUND`. These requests should add no `api_error` entries.
3. Verify positive 5xx logging with the production-mode regression suite or in an isolated staging environment. On the live service, use a naturally occurring 5xx if one is available. Compare its time, method, and route with the entry. Keep failure injection off the live service.

The app has no request correlation identifier. Compare nearby records by timestamp, method, area, and route. The log write is best effort, and journal or Docker retention follows host configuration. This logger covers errors that reach the Express handler. Reverse-proxy failures, process crashes, and any access logging configured outside the app have their own diagnostics and retention settings.
