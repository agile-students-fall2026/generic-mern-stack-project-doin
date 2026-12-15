# Production Readiness and Smoke Tests

Production origin · [https://157.230.56.210/](https://157.230.56.210/)

The December 14 Sprint 4 acceptance verified public HTTPS, direct navigation to an events route, liveness, database readiness, signed-in session restoration, and logout. The table below is a checklist for future releases. [Verified production deployment](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/actions/runs/49437496233) · [Issue #279](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/issues/279)

## Readiness

- `GET /api/health` returns HTTP 200 with `{"status":"ok"}` while Express is serving, including during MongoDB outages.
- `GET /api/ready` pings MongoDB with the application's scoped database user. It returns HTTP 200 with `{"status":"ready"}` when the ping succeeds and HTTP 503 with `{"status":"not ready"}` when MongoDB is unavailable or the ping times out. Both responses use `Cache-Control: no-store`.
- The readiness ping uses `Db.command()` with `AbortSignal.timeout(1500)`. This driver method forwards the abort signal to the in-flight operation.

Run the real-driver regression from the repository root with an installed local MongoDB 8 `mongod`. The test creates and removes its own authenticated loopback instance and enables the failpoint only there.

```bash
MONGOD_BINARY=/absolute/path/to/mongod \
  node back-end/node_modules/mocha/bin/mocha.js --no-config --fail-zero \
  back-end/test/local/readiness-timeout.test.js
```

## Production Test Setup

- Use two separate approved test accounts: Account A and Account B.
- Use separate browser sessions over HTTPS.
- Record the result of each test.
- Do not use real user accounts or modify existing user data.

## Production Smoke Tests

| Test | Expected Result | Result |
|---|---|---|
| Open application | Application loads over HTTPS | Pending |
| Health endpoint | HTTP 200, status ok | Pending |
| Readiness endpoint | HTTP 200, status ready | Pending |
| Login | Both accounts log in successfully | Pending |
| Create event | Account A creates a test event | Pending |
| Discover event | Account B finds the event | Pending |
| RSVP | Account B joins the event | Pending |
| Refresh | RSVP persists for both accounts | Pending |
| Edit event | Account B sees Account A's updated event after refreshing | Pending |
| Connection request | Account A sends a request to Account B | Pending |
| Accept connection | Account B accepts the request | Pending |
| Connection persistence | Connection remains visible after both accounts refresh | Pending |
| Leave event | Account B leaves and RSVP removal persists | Pending |
| Cancel event | Account A cancels the event and it disappears from discovery | Pending |
| Cleanup | Remove test connections and clean up test data using approved procedures | Pending |
| Logout | Both accounts log out successfully | Pending |

## Release Verification

Confirm the full deployed SHA from the running service before recording smoke results. For Compose, identify the running `app` container in project `doin` and inspect its image ID and revision label on the authorized host. Use exactly one running container.

```bash
container_id=$(docker ps -q --filter label=com.docker.compose.project=doin \
  --filter label=com.docker.compose.service=app)
image_id=$(docker inspect --type container --format '{{.Image}}' "$container_id")
docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$image_id"
```

For a CD-managed release, read the confirmed revision and image ID from the release manager on the host:

```bash
sudo python3 - <<'PY'
import json
from pathlib import Path

root = Path("/var/lib/doin-release")
if (root / "recovery.json").exists():
    raise SystemExit("Resolve pending recovery before recording smoke results")
state = json.loads((root / "state.json").read_text())
if state["pending"] is not None:
    raise SystemExit("Resolve pending recovery before recording smoke results")
print(state["current"]["image_id"], state["current"]["revision"])
PY
```

Match both values against the running image, then match the revision to the deploy job summary. If recovery is pending or any values disagree, resolve the release state before recording results. [Release recovery](continuous-deployment.md#recovery-and-capacity)

Recheck the running revision before signing off. If the release changed during the smoke, repeat the checks against the new revision.

- Deployment URL: Pending
- Full deployed commit SHA: Pending
- Date: Pending
- Tester: Pending
- Overall result: Pending
- Issues encountered: Pending

Production verification must be completed after deployment. Record failures and notify the team.
