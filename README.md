# Doin

**Less scrolling. More doing.**

Doin is a hobby-based social discovery app that helps people meet others with shared interests and find activities to do together. Instead of endless scrolling, the goal is to make it easier to turn common interests into real-world connections and events.

> **Project status (December 2026):** Sprint 1 established the React front-end prototype, and Sprint 2 introduced the Express.js back end and front-end integration. Sprint 3 introduces MongoDB Atlas persistence, Mongoose models, JWT-based authentication, development database seeding, and live database integration testing. The core database and authentication infrastructure is implemented. Remaining feature migrations and cross-feature regression testing are being finalized, with final integration verification tracked in issue #189.
## The problem

Finding people who share your hobbies can be difficult, particularly when moving to a new city or starting university. Existing social platforms offer ways to communicate, but do not always make it easy to discover activity partners and organize shared experiences.

## What Doin offers

The MVP focuses on profiles, interests, people discovery, events, and connections. The following features were developed for the **Sprint 1 front-end prototype**:

- **Welcome and account screens:** Welcome, registration, and login pages with form validation and simulated authentication.
- **Onboarding:** Interest selection and profile setup screens.
- **Profiles:** View and edit profile information, including username, bio, and interests.
- **Discover people:** Browse profiles, view individual people, and use search and interest filters.
- **Explore events:** Browse events, view event details, and search or filter available activities.
- **Event participation:** Join or leave events through the prototype interface, and browse joined and hosted events in My Events.
- **Event creation:** Enter event details and add a new event to the prototype's local event list.
- **Connections:** View connections and requests, send connection requests, and accept or decline incoming requests in the prototype.
- **Navigation and styling:** React Router navigation, reusable components, and layouts designed for mobile screens.

These features originated in the Sprint 1 front-end prototype.
Sprint 2 introduced backend integration, and Sprint 3 adds
MongoDB persistence and JWT-based authentication. Remaining
feature migrations and final cross-feature verification
are tracked in issue #189.

## Technology stack

| Layer | Technology | Status |
| --- | --- | --- |
| Front end | React, React Router, Vite, CSS / Tailwind CSS | Implemented; final integration verification pending |
| Back end | Node.js and Express.js | Implemented; remaining feature migrations in progress |
| Database | MongoDB Atlas and Mongoose | Connection, models, and seeding implemented |
| Authentication | JWT and session cookies | Core infrastructure implemented |
| Testing | Mocha, Chai, Supertest, c8 | Unit and live database testing infrastructure implemented |
| Project management | GitHub Issues and GitHub Projects | In use |

## Repository structure

```text
.
├── front-end/         # React application, components, styles, and mock data
├── back-end/          # Express application directory (Sprint 2 work)
├── ux-design/         # App map, wireframes, and design resources
├── README.md          # Project overview and setup instructions
└── CONTRIBUTING.md    # Team workflow and contribution guidelines
```

## Run the front end locally

### Prerequisites

- Node.js and npm. The front-end documentation specifies **Node.js 22.22 or newer**.
- Git, to clone the repository.

### Install and start

Clone the repository, then install the front-end dependencies:

```bash
git clone https://github.com/agile-students-fall2026/generic-mern-stack-project-doin.git
cd generic-mern-stack-project-doin/front-end
npm install
```

Start Vite's development server:

```bash
npm run dev
```

Open the local URL printed in the terminal, typically **http://localhost:5173**. Keep the terminal running while using the application.

If you have already cloned the repository, navigate to its `front-end` directory and run `npm install` followed by `npm run dev`.

### Other front-end commands

Run these from `front-end/`:

```bash
npm run build   # Create a production build
npm run lint    # Check code with oxlint
npm run preview # Preview the production build locally
```

Additional notes are available in [front-end/README.md](front-end/README.md).

To serve the production build locally, build the React
application and start Express:

```bash
# From the repository root
npm --prefix front-end run build
npm --prefix back-end start
```

Open http://localhost:5000 when using local development mode.
Include that exact browser origin in APP_ALLOWED_ORIGINS.

For deployed production environments, use NODE_ENV=production
and the application's exact HTTPS origin. Express serves
the built frontend and API through the same origin.

Vite preview is not a substitute for the integrated
Express application.

## Back-end development

The Express.js backend provides the API, health endpoint, JSON parsing, development CORS, and static serving. It validates Sprint 3 configuration at startup. MongoDB persistence is implemented for migrated features.
Remaining legacy in-memory operations are being migrated
as part of Sprint 3.

### Install and start

Use **Node.js 22.22 or newer**. From the repository root:

```bash
cd back-end
npm install --package-lock=false
```

If you are setting up a new local environment, copy `back-end/.env.example` to `back-end/.env`. Ask the database task owner for the development Atlas URI and use separate, restricted credentials for the test database. Generate a private JWT key for each environment with `openssl rand -hex 32` and put it in that environment's `JWT_SECRET`. Keep credentials in the private backend environment. Never put them in `.env.example`, Vite variables, logs, or browser code.

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | Required in development and production. Use a `mongodb://` or `mongodb+srv://` URI for that environment. |
| `TEST_MONGODB_URI` | Required in test mode. Include the test database name in the URI. Test mode always selects this setting. |
| `JWT_SECRET` | Exactly 64 hexadecimal characters. Generate an independent value for development, test, and production. |
| `APP_ALLOWED_ORIGINS` | Comma-separated browser origins in `scheme://host[:port]` form with no trailing slash. Local Vite typically uses `http://localhost:5173` and `http://127.0.0.1:5173`. Use the exact HTTPS application origin in production. |
| `NODE_ENV` | `development`, `test`, or `production`. Defaults to `development` when unset. Set `production` explicitly on the deployed server. |
| `PORT` | Decimal integer from `0` to `65535`. Defaults to `5000` when unset. Use `0` for an ephemeral port. |

Fill in `NODE_ENV` and `PORT` or remove their blank lines to use the defaults. Shell and deployment environment variables take precedence over `.env`. The origin list is validated at startup and is available to the authentication and CORS tasks.

Different connection strings can target the same database. Coordinate the test database and its restricted Atlas credentials with the owners of [#162](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/issues/162) and [#164](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/issues/164). The database test harness must verify the connected database before cleanup.

From the backend directory, start the server with `npm start`.

The server listens on **http://localhost:5000** by default. For automatic restarts when imported server files change, use `npm run dev` instead of `npm start`. Both commands read `PORT`; for example:

```bash
PORT=5001 npm run dev
```

Startup validates the configuration before opening a port. Stop the server with **Ctrl+C**. Check it from another terminal:

```bash
curl -i http://localhost:5000/api/health
```

The response is HTTP **200** with `{"status":"ok"}`. Unimplemented API routes return HTTP **404** JSON. Errors use `{"error":{"code":"...","message":"..."}}`; malformed JSON returns **400** with code `INVALID_JSON`. JSON bodies use Express's default **100 KB** limit; oversized bodies return **413**. Unexpected errors return **500** without exposing internal details.

Unsafe API requests must send an exact `Origin` from `APP_ALLOWED_ORIGINS`. Development and test CORS use that same list, allow credentials, and permit `Content-Type`. The production app uses same-origin requests.

### JWT authentication

Doin uses JWT-based authentication with HTTP-only session
cookies. Registration and login establish authenticated
sessions, and protected routes verify the session before
allowing access.

GET /api/users/me returns the authenticated user's public
profile. POST /api/auth/logout revokes the current session
and clears the session cookie.

Unsafe requests must provide an allowed Origin to protect
against cross-site request forgery. Authorization checks
ensure users can only perform permitted operations.

See the shared [authentication conventions](docs/authentication-conventions.md)
and [event API contracts](docs/event-api-contracts.md).

### MongoDB Atlas setup (Sprint 3)

Sprint 3 introduces persistent data storage using MongoDB Atlas
and Mongoose. The database architecture is documented in
[docs/database-architecture.md](docs/database-architecture.md).

MongoDB connectivity, shared models, development seeding,
and database testing infrastructure are implemented.
The steps below describe the required environment setup.
Remaining feature migrations are being finalized.

#### 1. Configure MongoDB Atlas

1. Create an account at https://www.mongodb.com/cloud/atlas.
2. Create or obtain access to the team's free MongoDB Atlas cluster.
3. Create a personal database user with readWrite permissions
   restricted to the assigned database.
4. Add your current IP address to the project's network access list.
5. Obtain the MongoDB connection URI using the Drivers connection option.
6. Use a separate database and restricted credentials for automated
   database testing.

Use doin_dev for development and doin_test or doin_test_<name>
for integration testing. Use separate credentials for each
environment.

Coordinate database access and database names with the team before
creating or modifying shared resources.

Do not expose the database to unrestricted network access unnecessarily.

#### 2. Configure environment variables

Create separate private environment files for development and integration testing. From `back-end/`, run:

```bash
cp -n .env.example .env
cp -n .env.example .env.test
```

Do not overwrite existing configured environment files.

**Development: `back-end/.env`**

```dotenv
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-host>/doin_dev
JWT_SECRET=<generated-secret>
APP_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

**Integration testing: `back-end/.env.test`**

```dotenv
NODE_ENV=test
PORT=0
TEST_MONGODB_URI=mongodb+srv://<test-user>:<password>@<cluster-host>/doin_test
JWT_SECRET=<separate-generated-secret>
APP_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Replace all placeholders with authorized private credentials. Remove unused blank variables from the environment templates.

Generate a separate JWT secret for each environment:

```bash
openssl rand -hex 32
```

Each JWT secret must contain exactly 64 hexadecimal characters.

Development and production use `MONGODB_URI`, which must not target a test database. Integration tests use `TEST_MONGODB_URI`, which must explicitly name `doin_test` or a database matching the supported `doin_test_<name>` convention.

Use separate restricted database credentials and coordinate exclusive access to the test database before running integration tests.

The backend defaults to port 5000. The Vite development server typically uses port 5173 and proxies `/api` and `/static` requests to port 5000.

If either port changes, update the relevant proxy configuration and allowed browser origins accordingly.

For a production deployment, explicitly set `NODE_ENV=production`, configure the production database and a separate JWT secret, and use the application's exact HTTPS origin in `APP_ALLOWED_ORIGINS`.

Never commit `.env` or `.env.test` to GitHub.

#### 3. Credential security

- Never commit `.env` files or real connection strings.
- Keep `.env.example` free of credentials.
- Do not share database passwords or JWT secrets in GitHub issues,
  pull requests, screenshots, or application logs.
- Use restricted database credentials appropriate for each environment.
- Coordinate credential sharing through the team's approved private
  communication channel.
- Rotate credentials immediately if they are accidentally exposed.

#### 4. Database initialization and seeding

The canonical seed fixtures are located in `back-end/src/data/seeds.js` and are mapped to MongoDB documents through `back-end/src/data/databaseFixtures.js`.

From the `back-end/` directory, run:

```bash
npm run seed
```

The implemented seed command populates users, events, and connection requests using the canonical fixtures.

The following safety requirements apply:

- `NODE_ENV` must explicitly be set to `development`.
- `MONGODB_URI` must explicitly target the `doin_dev` database.
- The script verifies the connected database before inserting records.
- The models must use the same database connection.
- Seed documents are validated before insertion.
- Existing account ID, email, and username conflicts are checked.
- Existing records are preserved using `$setOnInsert` and upsert operations.
- Test and production databases must never be used for development seeding.

Seed records retain their existing string identifiers for compatibility with the API contracts.

Coordinate with the team before seeding the shared development database. Automated integration tests use their own database and must not reset development or production data.

#### 5. Verify the application

After configuring the environment, install the backend dependencies:

```bash
npm install --package-lock=false
npm start
```

From a separate terminal, check the API health endpoint:

```bash
curl -i http://localhost:5000/api/health
```

An HTTP 200 response confirms that the API is responding.

The server establishes its MongoDB connection before
starting the HTTP listener. The health endpoint confirms
that the API is responding but does not independently
verify ongoing database connectivity or feature persistence.

Final application verification is tracked in issue #189.

#### 6. Database testing

From the back-end directory, run:

```bash
npm test
npm run test:coverage
npm run test:coverage:individual
npm run test:integration
npm run test:integration:coverage
```

The integration commands load .env.test and run tests
against a dedicated MongoDB test database.

To run individual coverage for tests attributed to a
specific contributor:

```bash
npm run test:coverage:individual -- --grep '\[Elize\]'
```

Replace Elize with the relevant contributor's test label.

The implemented database testing infrastructure verifies
the test database before cleanup. Integration tests must
never delete development or production data.

Coordinate exclusive access to shared test databases
before running integration tests.

See [back-end/TESTING.md](back-end/TESTING.md) for
additional testing instructions.
#### 7. Troubleshooting

| Problem | Possible solution |
| --- | --- |
| MongoDB connection timeout | Check Atlas network access, cluster availability, and the connection URI. |
| Authentication failed | Verify the database username, password, and permissions. |
| Invalid MongoDB URI | Check the URI format, hostname, database name, and encoded credentials. |
| Invalid JWT_SECRET | Generate a secret containing exactly 64 hexadecimal characters. |
| Invalid APP_ALLOWED_ORIGINS | Use exact origins without paths, trailing slashes, or wildcards. |
| Port already in use | Stop the existing server or configure another available port. |
| Missing environment configuration | Confirm that back-end/.env exists and contains the required variables. |
| Database test configuration rejected | Verify that TEST_MONGODB_URI explicitly names a separate test database. |

For the course's database requirements, see
[instructions-3-database.md](instructions-3-database.md).

### Back-end testing

The back end uses Mocha, Chai, Supertest, and c8 for automated testing. Mocha runs the tests, Chai checks the expected results, Supertest sends HTTP requests to Express endpoints, and c8 measures code coverage.

All test files are stored in `back-end/test/` and use the
`.test.js` extension. Isolated tests can import the Express
application directly from `src/app.js` without loading `.env`,
using real database credentials, or starting the server on port 5000.
Live MongoDB integration tests require a dedicated test database.

From the back-end directory, run:

```bash
npm test
```

To run tests and generate a code coverage report:
```bash
npm run test:coverage
```


Coverage results are displayed in the terminal, and an HTML report is generated in the back-end/coverage/ directory. Test files and the server entry point are excluded from coverage measurements.

Legacy Sprint 2 tests use `resetStore()` from `src/data/store.js`
to restore the original mock data between test cases.

Sprint 3 MongoDB integration tests require a dedicated test database
and the database isolation procedures defined in issue #164.


Additional testing conventions, examples, and instructions for contributing new tests are documented in 
[back-end/TESTING.md](back-end/TESTING.md).

### Browser regression testing

Browser regression harnesses exercise account workflows,
event discovery, event management, connections, navigation,
and responsive layouts using Playwright and Chromium.

Setup instructions and available test harnesses are
documented in the
[Browser integration guide](back-end/TESTING.md#browser-integration).

Final cross-feature browser regression verification is
tracked in [#189](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/issues/189).

### Application and static files

- `back-end/src/app.js` configures and exports the application **without opening a port**. Use `createApp({ config, publicDirectory, clientDirectory })` to supply configuration and isolated file fixtures in tests.
- `back-end/src/config.js` exports `loadConfig()` for reading `.env` and `validateConfig(env)` for checking an explicit set of values. Both return `{ nodeEnv, port, mongoUri, jwtSecret, allowedOrigins }`. `mongoUri` is the URI selected for the current mode, `jwtSecret` is a 32-byte `Buffer`, and `allowedOrigins` is an array of exact origin strings.
- `back-end/src/server.js` validates configuration, connects to MongoDB, and starts the HTTP listener with the validated application settings.
- `back-end/src/routes/index.js` contains the health route and is the place to mount later feature routers. Mount paths omit `/api` because `app.js` adds that prefix.
- `back-end/src/middleware/errorHandler.js` supplies the JSON 404 and final error handlers.
- Files in `back-end/public/` are served under `/static`, so `public/images/example.svg` becomes `/static/images/example.svg`. The initial directory has no demo images; feature owners can add their assets there.
- If `front-end/dist/index.html` exists **when Express starts**, Express serves the built React app and its assets. Build it with `npm run build` in `front-end/`, then start or restart Express. HTML page navigation falls back to that index for React Router. Missing API routes, static files, and asset files retain 404 responses. Without a build, the API and `/static` still work.

### Data storage and Sprint 3 migration

Sprint 2 uses a shared in-memory store located in
`back-end/src/data/store.js`, with canonical seed fixtures in
`back-end/src/data/seeds.js`.

During Sprint 3, dynamic data is being migrated to MongoDB through
Mongoose models. Database schemas, relationships, identifiers,
and persistence requirements are documented in
[docs/database-architecture.md](docs/database-architecture.md).

Legacy in-memory operations do not persist after restarting Express.
Existing in-memory tests use `resetStore()` to isolate test cases.

MongoDB integration tests use a separate test database
and the implemented database testing infrastructure
introduced in issue #164.

See [back-end/TESTING.md](back-end/TESTING.md) for additional
testing instructions and conventions.

## Project management and contributions

The team follows a Scrum workflow using GitHub Issues and a GitHub Project, with a Product Backlog and separate sprint backlogs and task boards.

- [Doin GitHub Project](https://github.com/orgs/agile-students-fall2026/projects/111)
- [Issues](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/issues)
- [CONTRIBUTING.md](CONTRIBUTING.md) for branches, pull requests, code review, and team conventions

Do not commit passwords, API keys, database credentials, or private `.env` files to the repository.

## Team

The team members and their **Sprint 0 roles** were:

| Member | GitHub | Sprint 0 role |
| --- | --- | --- |
| Elize Azzi | [ea3682](https://github.com/ea3682) | Stakeholder |
| Maurice Farfan | [MSF841](https://github.com/MSF841) | Developer |
| Alpartun Gunhan | [AlpartunG](https://github.com/AlpartunG) | Product Owner |
| Alp Ozbay | [ozbayalp](https://github.com/ozbayalp) | Scrum Master |

The team members and their **Sprint 1 roles** were:

| Member | GitHub | Sprint 1 role |
| --- | --- | --- |
| Elize Azzi | [ea3682](https://github.com/ea3682) | Scrum Master |
| Maurice Farfan | [MSF841](https://github.com/MSF841) | Product Owner |
| Alpartun Gunhan | [AlpartunG](https://github.com/AlpartunG) | Stakeholder |
| Alp Ozbay | [ozbayalp](https://github.com/ozbayalp) | Developer |

The team members and their **Sprint 2 roles** are:

| Member | GitHub | Sprint 2 role |
| --- | --- | --- |
| Elize Azzi | [ea3682](https://github.com/ea3682) | Developer |
| Maurice Farfan | [MSF841](https://github.com/MSF841) | Stakeholder |
| Alpartun Gunhan | [AlpartunG](https://github.com/AlpartunG) | Scrum Master |
| Alp Ozbay | [ozbayalp](https://github.com/ozbayalp) | Product Owner |

The team members and their **Sprint 3 roles** are:

| Member | GitHub | Sprint 3 role |
| --- | --- | --- |
| Elize Azzi | [ea3682](https://github.com/ea3682) | Product Owner |
| Maurice Farfan | [MSF841](https://github.com/MSF841) | Scrum Master |
| Alpartun Gunhan | [AlpartunG](https://github.com/AlpartunG) | Developer |
| Alp Ozbay | [ozbayalp](https://github.com/ozbayalp) | Stakeholder |

## Planned later features

Potential future additions, outside the current MVP, include direct messaging and more advanced interest-based recommendations.
