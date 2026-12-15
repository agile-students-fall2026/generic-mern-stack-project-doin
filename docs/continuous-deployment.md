# Doin continuous deployment (#281)

The [CD workflow](../.github/workflows/cd.yml) deploys automatically after successful CI on a push to `master`. GitHub builds and publishes the tested revision to private GHCR. The DigitalOcean Droplet pulls the image by digest and runs it in the existing Docker Compose project behind Nginx. The runtime environment stays on the Droplet at `/etc/doin/compose.env`.

On December 14, 2026, the team verified automatic publish and deployment of CI sequence 88. The running Compose image matched the release and the public liveness and readiness checks passed. [Verified CD run](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/actions/runs/49437496233)

## GitHub configuration

The production workflow uses these repository Actions variables.

| Repository variable | Value |
| --- | --- |
| `DOIN_CD_ENABLED` | Set to lowercase `true` in production. An unset or false value leaves the workflow in audit-only mode. |
| `DOIN_DEPLOY_PLATFORM` | `linux/amd64` or `linux/arm64`, matching the Droplet. The publishing job uses a runner of the corresponding architecture. |
| `DOIN_DEPLOY_HOST` | Droplet DNS hostname or IPv4 address. Use the same host in the pinned host-key entry. |
| `DOIN_DEPLOY_PORT` | SSH port. Omit for `22`. |

The `production` environment permits deployments from `master` and has no separate reviewer gate. Teammate review and required CI checks apply through branch protection before merge. The workflow reads these **environment secrets** under `production`.

| Environment secret | Value |
| --- | --- |
| `DOIN_DEPLOY_SSH_KEY` | Private key for the restricted `doin-deploy` account. |
| `DOIN_DEPLOY_KNOWN_HOSTS` | Pinned `known_hosts` entry for the Droplet. Verify the key through an independent trusted channel. For a nondefault port use `[host]:port`. |

Publishing uses the job's built-in `GITHUB_TOKEN` with `contents: read` and `packages: write`. Grant this repository Actions write access to the dedicated `ghcr.io/agile-students-fall2026/generic-mern-stack-project-doin` package. Review inherited and explicit write grants and protect changes to workflows that could obtain package write access. Audit and deploy have `contents: read` only. The Droplet uses a root-managed read-only login to private GHCR. Keep Atlas, JWT, and other runtime settings exclusively on the Droplet. [GitHub environment protection](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) · [GHCR package access](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)

The single-platform release build uses `--provenance=false` and `--sbom=false` to publish a single image manifest without Buildx attestations. During the GHCR compatibility probe, the repository token authenticated and uploaded blobs, but GHCR rejected the final attestation-bearing index. A retry with both flags and the same permissions published the single image manifest and returned its immutable digest. [Failed index push](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/actions/runs/49202190875) · [Successful manifest push](https://github.com/agile-students-fall2026/generic-mern-stack-project-doin/actions/runs/49202378575) · [Docker build attestations](https://docs.docker.com/build/metadata/attestations/)

## Verify an automatic release

1. Open the successful `master` CI run. Match its run number and full SHA to the **Audit completed CI run** summary in CD. CI completions for pull requests or feature branches are ineligible.
2. Confirm **Publish exact CI revision** and **Deploy and verify production** succeeded. Compare the image digest in the publish and deploy summaries. The deploy job succeeds after the host verifies the running image, liveness, and readiness.
3. Verify HTTPS and run the smoke checks appropriate to the release. Match the running revision before recording results. [Verify a running release](production-smoke-tests.md#release-verification)

### Rerun a release

Inspect the host's release state first if a previous deployment may have reached the host. When it is safe to retry the same release, choose **Re-run all jobs** on the CD workflow run. Both publishing and deployment require an audit from the current CD workflow attempt. That audit checks eligibility and the current activation value, which must be exactly lowercase `true`. A partial rerun that reuses an earlier audit skips the privileged jobs, even if the earlier audit authorized publishing. The host still rejects a CI run number it has already promoted or superseded. [GitHub Actions reruns](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

## Emergency deactivation

Set `DOIN_CD_ENABLED` to `false` and disable the **CD** workflow in GitHub Actions if an incident requires stopping new workflow runs. Cancel pending jobs. Check the status of jobs already running because they may have evaluated the switch earlier. Let an in-flight host transaction finish when safe. To block new SSH connections immediately, revoke the key on the Droplet and remove the environment secret. For any release that already started, inspect the host release state and run the recovery procedure below if needed. Disabling CD leaves the running app and its host-side configuration in place. Before reactivation, confirm the verified release, watermark, host access, and environment protection. [Disabling a workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows)

## Integration contract

1. CD subscribes to `workflow_run` completions for `CI`. The audit runs `deployment/ci-revision` with ID `452568100`. A successful, same-repository push to `master` yields the upstream run number and `head_sha`. Keep `master` protected from force-pushes. Use one stable CI workflow ID and run-number series. Coordinate a sequence migration before replacing that workflow. [GitHub workflow run event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)
2. #271 must run on master pushes. #272 must execute frontend lint, the production frontend build, frontend Node tests, and backend unit tests on that exact revision. Fail the upstream workflow if any required check fails or fails to run. Upstream CI uses isolated inputs and no production credentials. Keep a dry-run audit of the upstream run ID and SHA when testing the integration.
3. CD checks out tools at the trusted workflow commit (`github.workflow_sha`) in `release-tools` and the audited source at the exact CI SHA in `tested-source`. Publishing invokes the trusted `deployment/ci-image` from the source checkout. It rechecks the event and checkout, builds the exact commit archive, and returns the immutable manifest digest. The workflow checks the build's run number and SHA against the audit before passing the digest onward. The host checks image labels for the revision, run number, and SHA-256 of `compose.yaml`. The workflow uses no upstream artifacts or caches. [GitHub Container registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) · [Docker build metadata](https://docs.docker.com/reference/cli/docker/buildx/build/#metadata-file)
4. The release manager checks `GET /api/health` for HTTP 200 with `{"status":"ok"}` and `GET /api/ready` for HTTP 200 with `{"status":"ready"}`. Readiness returns a sanitized HTTP 503 when the bounded MongoDB ping fails. The manager checks both paths on host loopback without redirects, credentials, or forwarding headers. Confirm the endpoints on the running release and coordinate the HTTPS and database-backed smoke with the team. [Readiness checks and smoke tests](production-smoke-tests.md)
5. The deploy job serializes SSH releases in `doin-production` with in-flight cancellation disabled. GitHub may supersede pending jobs. The host lock and freshness floor also prevent overlap and stale deployment. The `production` job writes the SSH values to private temporary files, invokes `deployment/send-release` with the validated metadata, and cleans up the files on exit. On a nonzero exit or uncertain SSH outcome, inspect the host state before retrying. [GitHub Actions concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)

## Rebuild the deployment host

Use native Linux Docker Engine, a system-installed Docker Compose plugin, Python 3, and OpenSSH. Start from a verified manual Compose release that already provides both probe endpoints. Copy the reviewed `compose.yaml` to `/etc/doin/release-compose.yaml` byte for byte. Keep it, the release tools, the env file, and the state directory root-owned and writable only by root. The env file and state directory should use modes 0600 and 0700 respectively. The manual baseline must use the same project name doin, app service, and approved Compose file. When the Compose file changes, review and install the exact new file before deploying its corresponding image. An earlier release retains its original Compose configuration.

On a replacement host, an administrator installs the tools and adopts the running baseline:

~~~bash
sudo install -d -o root -g root -m 0700 /var/lib/doin-release
sudo install -d -o root -g root -m 0755 /usr/local/libexec
sudo install -o root -g root -m 0644 compose.yaml /etc/doin/release-compose.yaml
sudo install -o root -g root -m 0755 deployment/doin-release /usr/local/sbin/doin-release
sudo install -o root -g root -m 0755 deployment/doin-deploy-ssh /usr/local/libexec/doin-deploy-ssh
sudo /usr/local/sbin/doin-release adopt "$verified_baseline_sha" "$ci_watermark"
~~~

Set `verified_baseline_sha` to the recorded full SHA of the running release. Set `ci_watermark` to the verified baseline run number from the approved CI workflow. For a manual baseline without a corresponding CI run, record the highest run number already issued by that workflow at activation, including queued and in-progress runs, and use it as the explicit watermark. Leave CD inactive until you can establish a positive watermark. Adoption verifies the running image and both local endpoints, retains the image with a local tag, and rejects later requests at or below the watermark. For example, an adopted watermark of 10 rejects a delayed run 2 and a rerun of 10. Adoption relies on the operator to verify the SHA, watermark, and exact Compose file. Keep the private package’s read-only registry login in root’s Docker configuration on the Droplet. [GitHub CI run numbering](https://docs.github.com/en/actions/reference/workflows-and-actions/variables)

Provision a dedicated doin-deploy account with a locked password, key-only authentication, and a root-managed `authorized_keys` file. Keep the account out of the docker group and away from the Docker socket, release state, private env, and writable deployment paths. Permit the one CI public key with the following forced command. Enforce key-only authentication and disable interactive access for the account. Use an OpenSSH-compatible account shell so the forced command can run. Validate the server configuration and sudoers changes before reloading SSH. [OpenSSH authorized keys](https://man.openbsd.org/sshd#AUTHORIZED_KEYS_FILE_FORMAT)

~~~text
restrict,command="/usr/local/libexec/doin-deploy-ssh" ssh-ed25519 <approved-CI-public-key>
~~~

Install the following exact no-arguments sudo rule through visudo. The root command accepts one constrained request over stdin. Operator commands require arguments and are outside the rule. The wrapper accepts no remote stdin and can only ask the host to pull a digest from the dedicated package and start it through the reviewed Compose config. The key holder can request any eligible artifact published to that package, so registry write access and the protected CI gate are part of the deployment trust boundary. [Docker daemon attack surface](https://docs.docker.com/engine/security/#docker-daemon-attack-surface) · [sudoers command matching](https://www.sudo.ws/docs/man/sudoers.man/)

~~~text
doin-deploy ALL=(root) NOPASSWD: /usr/local/sbin/doin-release ""
~~~

Verify the Droplet's SSH host public key fingerprint through an independently trusted channel such as the DigitalOcean console. Store the corresponding `known_hosts` entry for the exact hostname and port in the protected deployment environment. Use the bracketed host-and-port spelling for a nondefault port. The sender requires a matching pinned key and disables automatic trust updates and alternate known-host databases. Test a wrong key, a disallowed command, and a permitted release on the isolated rehearsal host before activation. [SSH host verification](https://man.openbsd.org/ssh_config#StrictHostKeyChecking)

Keep automated release checks on loopback and use approved smoke accounts through HTTPS. If the approved smoke fails, use the operator rollback below and repeat the smoke.

## Recovery and capacity

Before replacing a container, the host durably writes a separate `recovery.json` with the prior release state and candidate. This record takes precedence over `state.json` while present, including when the latter was replaced but its directory sync failed. The host verifies the running image ID and both endpoints before syncing the promotion, then removes and syncs the recovery record before retiring any images. Health and readiness share a 30-second wall-clock budget across retries, headers, and bodies. A response that keeps sending bytes still expires within that budget.

A failed candidate triggers restoration and reverification of the previous image and Compose configuration. A failed or interrupted restoration leaves `recovery.json` available until the old release is verified and its state is synced. If journal removal reports an error after the verified state was synced, keep both images and inspect the files and running release. A present journal takes precedence and will restore the recorded prior release. The next request reconciles it under the lock, or an operator can run `sudo /usr/local/sbin/doin-release recover`. Reconcile promptly after a hard interruption because Docker may start the pending container on reboot. For a manual rollback after a verified deployment, run `sudo /usr/local/sbin/doin-release rollback`. It verifies the restored release and preserves the freshness floor. The live December 13, 2026 drill restored the retained image and its Compose configuration, verified health, readiness and HTTPS, then returned to the newer image with a second rollback. The CI watermark stayed unchanged. A second rollback swaps the current and previous releases again, so check the retained target before running it. For an interrupted release, use `recover` to reconcile the journal before selecting any further rollback. Repeat the [production smoke checks](production-smoke-tests.md) afterward.

Plan for a brief interruption on the single published port. The Droplet does no image builds and runs one app container. Reserve space for the running, previous, and candidate images plus logs. The manager checks for at least 1 GiB free in Docker's data filesystem before pulling. Also check the containerd image-store filesystem if it is on a separate mount. It removes only its retired image references after a successful promotion or verified rollback, and preserves the current and previous verified references. Inspect Docker disk usage and reclaim only confirmed unused release images if cleanup reports a problem or a host interruption leaves an extra image. Keep a consistent private runtime env during release and rollback. Coordinate secret rotation, incompatible database changes, and bridge changes separately so the previous release remains usable.

Local release-manager checks can be run with:

~~~bash
actionlint .github/workflows/ci.yml .github/workflows/cd.yml
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s deployment -p 'test_*.py'
~~~
