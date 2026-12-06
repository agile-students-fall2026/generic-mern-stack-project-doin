
# Doin Back-End Testing Guide

## Overview

We use Mocha, Chai, Supertest, and c8 to test our Express.js back end.

- Mocha: Runs automated tests.
- Chai: Checks expected results.
- Supertest: Tests Express API endpoints.
- c8: Measures code coverage.

## Running Tests

Navigate to the back-end directory:

```bash
cd back-end
npm install
```

Run all tests:

```bash
npm test
```

Run tests with code coverage:

```bash
npm run test:coverage
```

Coverage reports are generated in the `coverage/` directory.

## Test File Organization

All tests belong in the `test/` directory.

Name test files based on their features:

- `test/*.test.js` — Unit tests.
- `test/integration/*.test.js` — Database-backed integration tests.
- `test/helpers/` — Shared testing utilities.

- health.test.js
- auth.test.js
- profiles.test.js
- events.test.js
- participation.test.js
- connections.test.js
- event-and-relationship-contracts.test.js

## Writing Tests

Use ES module imports.

Example:

```javascript
import { expect } from 'chai'
import request from 'supertest'
import app from '../src/app.js'

describe('GET /api/health', () => {
  it('returns status ok', async () => {
    const response = await request(app).get('/api/health')

    expect(response.status).to.equal(200)
    expect(response.body).to.deep.equal({ status: 'ok' })
  })
})
```

Use describe() to group tests and it() to define individual test cases.

Test both successful requests and error responses.

## Mock Data

Doin uses one shared in-memory data store.

Tests that modify or depend on store data should reset it before each test:

```javascript
import { resetStore } from '../src/data/store.js'

beforeEach(() => {
  resetStore()
})
```

This prevents tests from affecting one another.

Do not create separate shared stores for different features.

## API Testing

Use Supertest to make requests directly to Express. Send a trusted
`Origin` configured through `createApp({ config })` for unsafe requests.

For migrated routes such as `GET /api/users/me`, send the JWT session
cookie. Legacy Sprint 2 feature tests still use `Mock-User-Id` on
routes awaiting migration.

New Sprint 3 database-backed tests use JWT authentication cookies
and persistent session records.

The focused #167 tests use test-only signing keys and mock database
operations. Atlas transaction checks require an isolated test database.

Check HTTP status codes and JSON responses.

## Code Coverage

We use c8 to measure back-end code coverage.

Run all tests with coverage:

```bash
npm run test:coverage
```
### Individual Developer Coverage

Each developer must write their own tests contributing at least 10% back-end code coverage.

To identify test ownership, include your name in the Mocha describe() block:

```javascript
describe('[Maurice] Connections API', () => {
  // Tests go here
})
```

To run only your own tests:

```bash
npm test -- --grep '\[Maurice\]'
```

To generate coverage using only your tests:

```bash
npm run test:coverage:individual -- --grep '\[Maurice\]'
```

Replace `Maurice` with your own name.

Individual coverage reports are saved in `coverage/individual/`.

The individual report measures code executed by the selected tests against the back-end source files. Coverage percentages may overlap between developers and do not automatically add up to 100%.

Each developer should commit their own tests so contributions are visible in Git history.

Mocha rejects a run that executes zero tests. The aggregate and individual
coverage commands use the same Mocha configuration and accept the same filters.

## Browser integration

The account and cross-feature harness runs a production build against an isolated Express server on
an ephemeral loopback port. It exercises independent sessions, cross-user
relationships and events, profile uploads, catalog recovery, guarded routes,
and long content at mobile and desktop widths.

Build the frontend and run the harness from the repository root:

```bash
npm --prefix front-end run build
node front-end/test/account-and-cross-feature-workflows.cjs
```

The harness requires an existing Playwright installation with Chromium. Playwright
is optional and is outside the project dependencies. Use the installed module by
setting `PLAYWRIGHT_MODULE` to its absolute package path, and set
`PLAYWRIGHT_BROWSERS_PATH` if your installation uses a separate browser cache:

```bash
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright \
PLAYWRIGHT_BROWSERS_PATH=/path/to/playwright-browsers \
node front-end/test/account-and-cross-feature-workflows.cjs
```

If you need to acquire Playwright or Chromium, get approval through the team’s
normal dependency process first. Set `DOIN_CLIENT_DIR` to test a build stored
outside `front-end/dist`. The harness prints scenario outcomes and measured upload
sizes and exits nonzero on a failed assertion or unexpected local HTTP failure.

Other browser harnesses under `front-end/test/` use the same isolated server and Playwright environment.

| Harness | Coverage |
|---|---|
| `shared-ui.cjs` | Shared controls, dialogs, notifications, and focus |
| `event-discovery.cjs` | Event search, filters, artwork, and refresh |
| `event-details.cjs` | Event details, attendance, and organizer actions |
| `event-forms-connections.cjs` | Event forms, connection cards, and responsive layout |
| `event-and-connection-workflows.cjs` | Event scheduling, images, guest capacity, and connection changes across sessions |
| `responsive-navigation-and-workflows.cjs` | Navigation context, filter restoration, and event, people, and profile flows across widths |
| `timezones-organizers-and-people-discovery.cjs` | Geographic and legacy timezones, organizer profiles, and Discover People eligibility |

Run the standalone event formatter checks with `node front-end/test/event-format.test.js` from the repository root.

## Team Conventions

- Store test files in back-end/test/.
- Name files using the .test.js extension.
- Use Mocha and Chai for tests.
- Use Supertest for HTTP endpoint testing.
- Reset shared mock data between tests.
- Test successful requests and common error cases.
- Run all tests before submitting a pull request.
- Coordinate changes to shared testing configuration.

## Sprint 3 — Database Testing and Seeding

### Database Isolation

Database-backed tests use an isolated MongoDB Atlas test database. Test data must never be stored in the shared development database.

The testing infrastructure enforces the following safeguards:

- `NODE_ENV` must be set to `test`.
- `TEST_MONGODB_URI` must explicitly identify a test database.
- Test database names must be `doin_test` or begin with `doin_test_`.
- Test and development connection URIs must differ.
- Cleanup requires a verified connection established through the test database helper.

Atlas test credentials must be restricted to the designated
test database. This permission restriction must be configured
and verified in MongoDB Atlas before running integration tests.

Developers should use individually assigned test databases to avoid interfering with one another's tests.

### Environment Configuration

Configure the following environment variables in a private test environment:

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Set to `test` |
| `TEST_MONGODB_URI` | Isolated MongoDB Atlas test connection |
| `JWT_SECRET` | Independent 64-character hexadecimal test signing secret |
| `APP_ALLOWED_ORIGINS` | Approved origins for API requests |

Create a private `back-end/.env.test` file containing the required test environment variables. The integration testing commands automatically load this file.

Use an individually assigned test database and restricted Atlas credentials. Verify the database permissions before running integration tests.

The `.env.test` file must never be committed to version control.
Never commit database credentials, connection strings containing credentials, or JWT secrets.

### Testing Commands

Run the existing unit tests:

`npm test`

Run unit tests with coverage:

`npm run test:coverage`

Run individual developer coverage:

`npm run test:coverage:individual -- --grep '\[Maurice\]'`

Run database integration tests after configuring the isolated test environment:

`npm run test:integration`

Run database integration tests with coverage:

`npm run test:integration:coverage`

The integration tests are separated from ordinary unit tests because they require an active database connection. All testing commands preserve the fail-zero requirement.

### Database Helpers

Located in `test/helpers/database.js`:

- `connectTestDatabase()` — Establishes and verifies a test database connection.
- `clearTestDatabase()` — Removes documents from registered test collections while preserving indexes.
- `disconnectTestDatabase()` — Closes the database connection.
- `assertTestConnection()` — Verifies that a model uses the approved test connection.

Database-backed test suites should connect before testing, clear test data between tests, and disconnect after testing.

### Shared Fixtures

Canonical seed data is maintained in `src/data/seeds.js`.

The shared fixture functions in `src/data/databaseFixtures.js` convert existing records into MongoDB documents while preserving their string IDs.

Available functions:

- `toDatabaseDocument()`
- `getUserFixtures()`
- `getEventFixtures()`
- `getConnectionRequestFixtures()`

The `seedTestDatabase()` helper in `test/helpers/fixtures.js` populates an empty test database using the supplied Mongoose models.

Fixture functions return independent copies of the original seed data.

### Authenticated API Testing

Authentication helpers are located in `test/helpers/auth.js`.

- `getTestAuthConfig()` — Validates test authentication configuration.
- `createTestSession(Session, userId)` — Generates a signed JWT and its corresponding database session.
- `authenticateRequest(request, session)` — Attaches the authentication cookie and approved Origin header to a Supertest request.

Authenticated tests require an existing eligible test user. Canonical seed users do not have login credentials.

### Development Seeding

The development seed command uses the shared environment configuration, database connection module, and Mongoose models.

The command verifies development mode and the expected database name before inserting missing records. Existing records are preserved, and the database connection is closed when execution finishes.

Live seeding verification remains pending the availability of all shared models and development database access.

The intended development seed command is:

`npm run seed`

Development seeding must not run automatically during normal server startup. Authentication sessions are never seeded.

The executable seed command remains pending integration with the shared database connection and Mongoose models.

### Integration Status

The initial database safety, fixture, development seeding, and authentication helper unit tests are implemented.

Live Atlas connectivity, database cleanup, persistent seeding, and JWT session integration must be verified before the database testing infrastructure is considered complete.