# Doin

**Less scrolling. More doing.**

Doin is a hobby-based social discovery app that helps people meet others with shared interests and find activities to do together. Instead of endless scrolling, the goal is to make it easier to turn common interests into real-world connections and events.

**Live application** · [https://157.230.56.210/](https://157.230.56.210/)

## The problem

Finding people who share your hobbies can be difficult, particularly when moving to a new city or starting university. Existing social platforms offer ways to communicate, but do not always make it easy to discover activity partners and organize shared experiences.

## What Doin offers

- Register, sign in, select interests, and set up or edit a profile.
- Search for people by name or username, filter by interests, and open public profiles to see the complete interest list and shared matches.
- Discover events with search and category, location, and date filters. Create, edit, and cancel events with a schedule in the event’s time zone.
- RSVP to or leave events and browse upcoming and past events in My Events.
- Send, accept, decline, or cancel connection requests and disconnect from an existing connection.

## Technology stack

| Layer | Technology |
| --- | --- |
| Front end | React 19, React Router 8, Vite 8, CSS, and Tailwind CSS 4 |
| Back end | Node.js 22 and Express 5 |
| Database | MongoDB Atlas and Mongoose 9 |
| Authentication | Signed JWTs, HTTP-only cookies, and revocable sessions stored in MongoDB |
| Testing | Mocha, Chai, Supertest, c8, Node.js test runner, and Playwright with Chromium |
| Deployment | DigitalOcean, Nginx, Let’s Encrypt HTTPS, Docker Compose, GitHub Actions and GHCR |
| Project management | GitHub Issues and GitHub Projects |

## Repository structure

```text
.
├── front-end/         # React application and browser regression harnesses
├── back-end/          # Express API, Mongoose models, seeding, and tests
├── ux-design/         # App map, wireframes, and design resources
├── README.md          # Project overview and setup instructions
└── CONTRIBUTING.md    # Team workflow and contribution guidelines
```

## Run locally

Use Node.js **22.22.0 or newer** and npm. CI and the production image use Node.js 22.22.3. From a fresh checkout, install both sets of dependencies.

```bash
npm --prefix front-end ci
npm --prefix back-end ci
```

Save the grading environment supplied through the course’s private channel as `back-end/.env`. It must contain the grading database URI, signing key, and exact local origin. See the placeholders below if you are using an assigned development database. Local grading uses npm and the supplied database. Docker, SSH access, and GHCR credentials are only for deployment operators.

Run each command in a separate terminal from the repository root.

```bash
npm --prefix back-end run dev
```

```bash
npm --prefix front-end run dev
```

Open the URL printed by Vite, usually `http://localhost:5173`, and register to start the onboarding flow. Vite forwards `/api` and `/static` to Express on port 5000. If Vite selects a different port, add its exact origin to `APP_ALLOWED_ORIGINS` and restart Express. If Express fails to start, check whether the grading database is reachable from your network and verify the private environment with the team.

To run the built application through one local server, add `http://localhost:5000` to `APP_ALLOWED_ORIGINS`, stop the dev server on port 5000, and run:

```bash
npm --prefix front-end run build
npm --prefix back-end start
```

Open `http://localhost:5000`. Express connects to MongoDB before it starts listening. The endpoints `/api/health` and `/api/ready` report HTTP liveness and database readiness.

### Environment configuration

Obtain database access and the assigned database names from the team. Use separate Atlas users with `readWrite` permissions restricted to their assigned databases. Add your IP address to the Atlas project's network access list.

For your own environment, copy the template to `back-end/.env` and replace the placeholders. Generate an independent `JWT_SECRET` with `openssl rand -hex 32`. The separate `back-end/.env.test` file is only needed for database integration tests. Environment variables already set in the shell take precedence over file values. [Environment template](back-end/.env.example)

| Variable | Required value |
| --- | --- |
| `NODE_ENV` | `development` by default. Set `test` for Atlas test runs and `production` for deployments. Set `development` explicitly for seeding. |
| `PORT` | Backend HTTP port, 5000 by default when unset. Use `0` to request an ephemeral port. |
| `APP_LISTEN_HOST` | Optional IPv4 or IPv6 listen address. Omit it to use Node’s default listener. Compose sets the container listener to `0.0.0.0`. |
| `APP_TRUST_PROXY_IP` | Optional production proxy peer override, limited to one private IPv4 address or `127.0.0.1`. Compose sets it to the dedicated bridge gateway. |
| `MONGODB_URI` | Required for development and production. Use the URI for that environment. Development seeding requires the database name `doin_dev`. |
| `TEST_MONGODB_URI` | Required in test mode. Explicitly name `doin_test` or `doin_test_<name>` in the URI. |
| `JWT_SECRET` | Exactly 64 hexadecimal characters for the Express app. Use an independent signing key in each environment. |
| `APP_ALLOWED_ORIGINS` | Comma-separated exact browser origins, including the scheme, actual frontend hostname, and port when it is part of the origin. |

Use the development settings in `back-end/.env`.

```dotenv
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb+srv://<dev-user>:<dev-password>@<cluster-host>/doin_dev
JWT_SECRET=<development-secret>
APP_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

The backend treats `http://localhost:5173` and `http://127.0.0.1:5173` as different origins. Match the URL actually open in the browser. If Vite starts on `http://localhost:5174`, include that exact origin and restart Express. Omit paths, trailing slashes, and wildcards. The allowlist applies to unsafe requests, including requests sent through the Vite proxy. Development and test CORS allow credentials from the configured origins.

Use the Atlas test settings in `back-end/.env.test`.

```dotenv
NODE_ENV=test
PORT=0
TEST_MONGODB_URI=mongodb+srv://<test-user>:<test-password>@<cluster-host>/doin_test_yourname
JWT_SECRET=<separate-test-secret>
APP_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Development and production use `MONGODB_URI`. Test mode uses `TEST_MONGODB_URI` with a separate database and restricted credentials. The ordinary Atlas integration command clears documents from its registered test collections. Reserve an isolated database for the run and keep development and production data out of it. Keep private environment files, credentials, and signing keys out of version control, Vite variables, logs, and browser code. [Database test setup](back-end/TESTING.md#atlas-integration-tests)

### Development seeding

Run `npm --prefix back-end run seed` from the repository root to add the canonical user, event, and connection request fixtures. Set `NODE_ENV=development` explicitly and name `doin_dev` in the development URI. Coordinate access before seeding a shared development database. The seed command validates fixtures, rejects account collisions, and preserves existing records. Express startup leaves the database as supplied. Seeded profiles have no login credentials. Register through the app to create a login.

### JWT authentication and persistence

Registration and login set an HTTP-only, `SameSite=Strict` cookie containing a signed JWT. Protected routes require a valid JWT and an active MongoDB session. `GET /api/users/me` restores the signed-in profile, and `POST /api/auth/logout` revokes the current session and clears its cookie. Production cookies also require HTTPS. The legacy `Mock-User-Id` header is rejected as an authentication mechanism. [Authentication conventions](docs/authentication-conventions.md) · [Authorization audit #190](back-end/TESTING.md#authorization-audit-190)

MongoDB stores accounts, profiles, interests, sessions, events, attendance, and relationship records. The legacy in-memory store at `back-end/src/data/store.js` is exclusively for isolated tests. The Express runtime and the migrated browser harnesses use MongoDB. Canonical seed templates in `back-end/src/data/seeds.js` provide data for development seeding and supported test fixtures. [Database architecture](docs/database-architecture.md)

### Application and static files

`back-end/src/app.js` exports `createApp`, which lets tests create isolated Express applications without opening a port. `back-end/src/server.js` validates the environment, opens the database connection, and starts the HTTP listener. Express serves backend public files under `/static` and serves the React build when `front-end/dist/index.html` exists at startup. HTML navigation falls back to the React index. Missing API routes, static files, and assets return 404.

### Back-end testing

Run the unit tests from the repository root. Configure the private test environment before running the Atlas integration suite.

```bash
npm --prefix back-end test
npm --prefix back-end run test:integration
```

The unit suite uses isolated fixtures and needs no Atlas connection. The integration script loads `back-end/.env.test`. [Database cleanup, focused runs, and coverage commands](back-end/TESTING.md)

### Front-end and browser testing

Run the frontend quality checks from the repository root.

```bash
npm --prefix front-end run lint
npm --prefix front-end run build
node --test 'front-end/test/*.test.js'
```

The eight migrated Playwright harnesses run the built app against Express with real JWT sessions and disposable Atlas test collections. The standalone JWT harness uses a local synthetic HTTP fixture for session and failure handling. [Browser setup and commands](back-end/TESTING.md#browser-integration)

## Production deployment

Nginx on a DigitalOcean Droplet terminates Let’s Encrypt HTTPS, redirects HTTP to HTTPS, and proxies the application to `127.0.0.1:5000`. Docker Compose runs one non-root Express container. It serves the built React app, deep links, `/api`, and `/static` under the same origin. MongoDB Atlas stores persistent data and sessions. [Production smoke tests](docs/production-smoke-tests.md)

Compose supplies production mode, the listen address and port, and the trusted proxy peer. The Droplet’s root-owned `/etc/doin/compose.env` supplies the private settings:

```dotenv
MONGODB_URI=mongodb+srv://<production-user>:<production-password>@<cluster-host>/<production-database>
JWT_SECRET=<independent-64-character-hex-key>
APP_ALLOWED_ORIGINS=https://157.230.56.210
```

### Continuous integration and deployment

GitHub Actions CI runs on pushes and pull requests. It installs from both lockfiles, runs frontend lint, build, and Node tests, and runs the backend unit suite. A successful CI run for a push to `master` triggers automatic CD. CD builds the exact tested revision, publishes the image to private GHCR, and deploys it by digest over restricted SSH. The host verifies the running image, HTTP liveness, and Atlas readiness before promoting the release. [CI checks](docs/continuous-integration.md) · [CD runbook](docs/continuous-deployment.md)

### Rollback

For an approved production rollback, an operator runs `sudo /usr/local/sbin/doin-release rollback` on the Droplet. The release manager restores and verifies the previous image and its Compose configuration. Then repeat the public HTTPS health and readiness checks and the smoke tests appropriate to the release. The team verified a live rollback and restoration on December 13, 2026. [Rollback and interrupted release recovery](docs/continuous-deployment.md#recovery-and-capacity)

### Completed extra credit

- Full-stack Docker image deployed with Docker Compose.
- GitHub Actions continuous integration for pushes and pull requests.
- Fully automatic continuous deployment of successful `master` revisions, with verified promotion and rollback.

## Project management and contributions

The team follows a Scrum workflow using GitHub Issues and a GitHub Project, with a Product Backlog and separate sprint backlogs and task boards.

- [Doin GitHub Project](https://github.com/orgs/agile-students-fall2026/projects/111)
- [Issues](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/issues)
- [CONTRIBUTING.md](CONTRIBUTING.md) for branches, pull requests, code review, and team conventions

Do not commit passwords, API keys, database credentials, or private `.env` files to the repository.

## Team

### Sprint 4 responsibilities

| Member | GitHub | Responsibilities |
| --- | --- | --- |
| Elize Azzi | [ea3682](https://github.com/ea3682) | Event search and filtering, RSVP and event lifecycle, production readiness and release smoke tests |
| Maurice Farfan | [MSF841](https://github.com/MSF841) | People Discovery and shared interests, connections, refresh and empty states, notifications and recovery testing |
| Alpartun Gunhan | [AlpartunG](https://github.com/AlpartunG) | DigitalOcean, Nginx and HTTPS, production configuration and security, Docker and CI/CD, final integration and documentation |
| Alp Ozbay | [ozbayalp](https://github.com/ozbayalp) | Mobile layout and accessibility, authentication and profile forms, regression coverage and production data verification |

[Assigned Sprint 4 issues](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/issues?q=is%3Aissue%20label%3A%22Sprint%204%22)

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


The team members and their **Sprint 4 roles** are:

| Member | GitHub | Sprint 4 role |
| --- | --- | --- |
| Elize Azzi | [ea3682](https://github.com/ea3682) | Scrum Master |
| Maurice Farfan | [MSF841](https://github.com/MSF841) | Developer |
| Alpartun Gunhan | [AlpartunG](https://github.com/AlpartunG) | Stakeholder |
| Alp Ozbay | [ozbayalp](https://github.com/ozbayalp) | Product Owner |

## Planned later features

Potential future additions, outside the current MVP, include direct messaging and more advanced interest-based recommendations.
