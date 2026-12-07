# Doin

**Less scrolling. More doing.**

Doin is a hobby-based social discovery app that helps people meet others with shared interests and find activities to do together. Instead of endless scrolling, the goal is to make it easier to turn common interests into real-world connections and events.

> **Project status (December 2026):** Sprint 1 established the React front-end prototype, and Sprint 2 introduced the Express.js back end and front-end integration. Sprint 3 focuses on MongoDB persistence, Mongoose models, JWT authentication, and database integration testing. Database integration is currently in progress.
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

These are **front-end demonstration flows**, not a production-ready implementation. Many interactions currently rely on mock data or React state. Data may be lost on refresh or when the app restarts, and account actions do not yet authenticate against a production back end.

## Technology stack

| Layer | Technology | Status |
| --- | --- | --- |
| Front end | React, React Router, Vite, CSS / Tailwind CSS | Implemented and undergoing integration |
| Back end | Node.js and Express.js | Implemented; database migration in progress |
| Database | MongoDB Atlas and Mongoose | Sprint 3 integration in progress |
| Authentication | JWT | Sprint 3 implementation in progress |
| Testing | Mocha, Chai, Supertest, c8 | Implemented; database tests in progress |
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

## Back-end development

The Express.js backend provides the API, health endpoint, JSON parsing, development CORS, and static serving. It validates Sprint 3 configuration at startup. The current data store is in memory until the MongoDB integration is in place.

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

`GET /api/users/me` reads the verified session cookie and returns the public user profile with `Cache-Control: no-store`. `POST /api/auth/logout` uses the trusted Origin to revoke the current session and returns 204 while clearing the cookie. Registration and login issue session cookies through the #166 integration. See the [authentication conventions](docs/authentication-conventions.md#13-ownership-and-integration-order) for the shared interfaces.

### MongoDB Atlas setup (Sprint 3)

Sprint 3 introduces persistent data storage using MongoDB Atlas
and Mongoose. The database architecture is documented in
[docs/database-architecture.md](docs/database-architecture.md).

Database integration is currently being implemented. The steps below
describe the required environment setup.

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

From the repository root, run:

```bash
cd back-end
cp -n .env.example .env
```

Open `back-end/.env` and configure the following variables:

| Variable | Description |
| --- | --- |
| MONGODB_URI | MongoDB connection URI for development or production. |
| TEST_MONGODB_URI | Separate test database URI with an explicit database name. Required in test mode. |
| JWT_SECRET | Exactly 64 hexadecimal characters, representing a 32-byte secret. |
| APP_ALLOWED_ORIGINS | Comma-separated list of permitted application origins. |
| NODE_ENV | development, test, or production. Defaults to development when omitted. |
| PORT | HTTP server port. Defaults to 5000 when omitted. |

An example development configuration is:

```dotenv
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-host>/<database>
TEST_MONGODB_URI=mongodb+srv://<test-user>:<password>@<cluster-host>/<test-database>
JWT_SECRET=<generated-64-character-hexadecimal-secret>
APP_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
NODE_ENV=development
PORT=5000
```

Replace all placeholders with the appropriate private configuration.

Generate a JWT secret using:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use independent secrets for different environments. Production
application origins must use HTTPS.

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

The canonical seed fixtures are located in:

`back-end/src/data/seeds.js`

The database architecture defines four collections:

- users
- events
- connectionRequests
- sessions

The seeding infrastructure is being implemented in issue #164.
The seed command and database initialization procedure will be
documented once that implementation is available.

Seed records retain their existing string identifiers to preserve
compatibility with the API contracts.

Do not manually delete or reset the shared development database
when preparing automated tests.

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

The health response alone does not verify MongoDB connectivity.
Database connectivity and persistence must be verified after
the connection implementation in issue #162 is integrated.

#### 6. Database testing

The existing backend test commands are:

```bash
npm test
npm run test:coverage
```

MongoDB integration tests must use the dedicated test database
configured through TEST_MONGODB_URI.

The test infrastructure must verify the connected database before
performing cleanup operations. Tests must never remove development
or production data.

Database-specific initialization and test commands will be finalized
with issue #164.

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

MongoDB integration tests will use a separate test database and
the database testing infrastructure defined in issue #164.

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
