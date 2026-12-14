"""One-off read-only artifact verifier, apart from the separately authorized build/push."""
import base64
import collections
import gzip
import hashlib
import importlib.machinery
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.error
import urllib.parse
import urllib.request

REPO = "agile-students-fall2026/generic-mern-stack-project-doin"
KNOWN_PRIVATE = "sha256:af9eb2eab9f67ae39db407864e1a855fecfa6937774445bd2806d0e4ae752be1"
REG = "https://ghcr.io"
IMAGE = "ghcr.io/" + REPO
ROOT = Path(os.environ["RUNNER_TEMP"])
REV = os.environ["REV"]
ACCEPT = ", ".join((
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
))
SENSITIVE = re.compile(
    rb"-----BEGIN (?:(?:RSA|OPENSSH|EC|DSA|ENCRYPTED) )?PRIVATE KEY-----[ \t]*(?:\r?\n|\\n|\\r\\n)[A-Za-z0-9+/]{24,}"
    rb"|(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})"
    rb"|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bAIza[A-Za-z0-9_-]{35}\b"
    rb"|(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}|xox[baprs]-[A-Za-z0-9-]{20,})"
    rb"|\bmongodb(?:\+srv)?://[^/\s:'\"]+:[^/\s@'\"]+@"
    rb"|://[^/:\s'\"]+:[^/\s@'\"]+@[^/\s'\"]+"
    rb"|(?:JWT_SECRET|MONGODB_URI|NPM_TOKEN|GHCR_TOKEN|DOIN_DEPLOY_SSH_KEY)\s*=\s*['\"]?[A-Za-z0-9_:+/.-]{20,}",
    re.I,
)
SOURCE_PATTERNS = (b"mongodb+srv://", b"mongodb.net", b"157.230.56.210")
DIGEST = re.compile(r"sha256:[a-f0-9]{64}")
DIGEST_PREFIX = "sha256:"


def require(test, message):
    if not test:
        raise RuntimeError(message)


def check_digest(data, digest):
    require(DIGEST_PREFIX + hashlib.sha256(data).hexdigest() == digest, "Content digest mismatch")


def req(url, auth=None):
    r = urllib.request.Request(url, headers={"Accept": ACCEPT}, method="GET")
    if auth:
        # Do not propagate auth on a blob CDN redirect.
        r.add_unredirected_header("Authorization", auth)
    return urllib.request.urlopen(r, timeout=45)


def registry_token(authenticated):
    params = urllib.parse.urlencode({"service": "ghcr.io", "scope": f"repository:{REPO}:pull"})
    auth = None
    if authenticated:
        credentials = os.environ["GITHUB_ACTOR"] + ":" + os.environ["GHCR_TOKEN"]
        auth = "Basic " + base64.b64encode(credentials.encode()).decode()
    with req(f"{REG}/token?{params}", auth) as response:
        data = json.load(response)
    return "Bearer " + (data.get("token") or data["access_token"])


def manifest(ref, token):
    with req(f"{REG}/v2/{REPO}/manifests/{ref}", token) as f:
        return f.read(), f.headers.get("Docker-Content-Digest")


def denied(call, allowed):
    try:
        call()
    except urllib.error.HTTPError as e:
        require(e.code in allowed, f"Unexpected registry or package status HTTP {e.code}")
        return
    raise RuntimeError("Expected resource absence or anonymous denial was not observed")


def check_privacy(ref):
    # The REST Packages endpoint requires authorization even for metadata queries.
    denied(lambda: req("https://github.com/orgs/agile-students-fall2026/packages/container/generic-mern-stack-project-doin"), (404,))
    denied(lambda: manifest(ref, registry_token(False)), (401, 403, 404))


def git_ci_receipt():
    run = json.loads((ROOT / "verified-ci.json").read_bytes())
    jobs = json.loads((ROOT / "verified-ci-jobs.json").read_bytes())["jobs"]
    require(run["id"] == 49205331478 and run["run_number"] == 45 and run["head_sha"] == REV, "Unexpected CI receipt")
    require(run["path"] == ".github/workflows/ci.yml" and run["workflow_id"] == 452568100, "Unexpected CI workflow")
    good = {"Backend unit tests", "Frontend checks", "Required CI checks"}
    require(good <= {j["name"] for j in jobs if j["conclusion"] == "success"}, "Required CI checks did not all pass")
    (ROOT / "verified-event.json").write_text(json.dumps({
        "action": "completed", "repository": run["repository"], "workflow_run": run,
    }))


def preflight():
    token = registry_token(True)
    data, header = manifest(KNOWN_PRIVATE, token)
    check_digest(data, KNOWN_PRIVATE)
    require(header == KNOWN_PRIVATE, "Known private package could not be proven")
    check_privacy(KNOWN_PRIVATE)
    denied(lambda: manifest(REV, token), (404,))
    print("Existing private digest readable with repository token only; exact revision tag is absent.")


def fetch_blob(descriptor, token, path):
    digest = descriptor["digest"]
    require(DIGEST.fullmatch(digest), "Invalid blob digest")
    sha = hashlib.sha256()
    with req(f"{REG}/v2/{REPO}/blobs/{digest}", token) as src, path.open("wb") as dst:
        while chunk := src.read(1_048_576):
            sha.update(chunk)
            dst.write(chunk)
    require(DIGEST_PREFIX + sha.hexdigest() == digest and path.stat().st_size == descriptor["size"], "Blob size or digest mismatch")


def base_layers():
    dockerfile = Path("Dockerfile").read_text()
    m = re.search(r"^FROM (node:[^ \n]+)@(sha256:[a-f0-9]{64}) AS base$", dockerfile, re.M)
    require(m is not None, "Pinned public Node base expected")
    base, pinned = m.groups()
    def get(ref):
        return subprocess.check_output(["docker", "buildx", "imagetools", "inspect", "--raw", ref])
    raw = get(f"{base}@{pinned}")
    check_digest(raw, pinned)
    index = json.loads(raw)
    if "manifests" not in index:
        return [x["digest"] for x in index["layers"]]
    children = [x["digest"] for x in index["manifests"] if x.get("platform") == {"architecture": "amd64", "os": "linux"}]
    require(len(children) == 1, "Unique linux/amd64 pinned Node base expected")
    raw = get(f"{base}@{children[0]}")
    check_digest(raw, children[0])
    return [x["digest"] for x in json.loads(raw)["layers"]]


def hash_stream(stream):
    sha = hashlib.sha256()
    while chunk := stream.read(1_048_576):
        sha.update(chunk)
    return DIGEST_PREFIX + sha.hexdigest()


def inspect_bytes(stream, source):
    found, metadata = False, False
    sha, tail = hashlib.sha256(), b""
    while data := stream.read(1_048_576):
        sha.update(data)
        sample = tail + data
        if not found:
            found = bool(SENSITIVE.search(sample))
        if source and not metadata:
            metadata = any(p in sample.lower() for p in SOURCE_PATTERNS)
        tail = sample[-4096:]
    return found, metadata, sha.hexdigest()


def registry_urls():
    deps = 0
    for path in ("back-end/package-lock.json", "front-end/package-lock.json"):
        for pkg in json.loads(Path(path).read_text())["packages"].values():
            if "resolved" in pkg:
                deps += 1
                url = urllib.parse.urlparse(pkg["resolved"])
                require(url.scheme == "https" and url.netloc == "registry.npmjs.org" and not url.query and not url.fragment, "Nonpublic dependency URL")
    return deps


def npm_file_matches(name, sha, packages, cache):
    parts = Path(name).parts
    require(parts[:3] == ("app", "back-end", "node_modules"), "Unexpected dependency location")
    end = 5 if parts[3].startswith("@") else 4
    lock_path = "/".join(parts[2:end])
    pkg = packages.get(lock_path)
    if not pkg:
        return False
    if lock_path not in cache:
        url = urllib.parse.urlparse(pkg["resolved"])
        require(url.scheme == "https" and url.netloc == "registry.npmjs.org" and not url.query and not url.fragment, "Unverified npm origin")
        with urllib.request.urlopen(pkg["resolved"], timeout=30) as response:
            require(urllib.parse.urlparse(response.geturl()).netloc == "registry.npmjs.org", "Unexpected npm download redirect")
            raw = response.read(12 * 1024 * 1024 + 1)
        require(len(raw) <= 12 * 1024 * 1024, "Potential dependency match exceeds verification budget")
        actual = "sha512-" + base64.b64encode(hashlib.sha512(raw).digest()).decode()
        require(actual in pkg["integrity"].split(), "Public npm package does not match lockfile")
        cache[lock_path] = raw
    member = "package/" + "/".join(parts[end:])
    with tarfile.open(fileobj=io.BytesIO(cache[lock_path]), mode="r:gz") as release:
        entry = release.getmember(member)
        if not entry.isfile():
            return False
        with release.extractfile(entry) as source:
            return hash_stream(source) == DIGEST_PREFIX + sha


def audit():
    digest = (ROOT / "verified-release-digest").read_text().strip()
    require(DIGEST.fullmatch(digest), "Invalid release digest")
    token = registry_token(True)
    raw, header = manifest(digest, token)
    tagged_raw, tagged_header = manifest(REV, token)
    check_digest(raw, digest)
    require(header == tagged_header == digest and raw == tagged_raw, "SHA tag and immutable digest differ")
    check_privacy(digest)
    m = json.loads(raw)
    require(m["schemaVersion"] == 2 and m["mediaType"] in ACCEPT.split(", ")[:2] and "manifests" not in m and "subject" not in m, "Not a single-platform image manifest")
    require(not SENSITIVE.search(raw), "Unexpected secret-shaped manifest content")
    print(f"Artifact digest={digest} media_type={m['mediaType']}; revision tag matches; anonymous pull denied.")

    layers = m["layers"]
    base = base_layers()
    require([x["digest"] for x in layers[:len(base)]] == base, "Registry layers do not match the pinned Node base")
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        p = Path(tmp) / "blob"
        fetch_blob(m["config"], token, p)
        config_raw = p.read_bytes()
        require(not SENSITIVE.search(config_raw) and not any(pat in config_raw.lower() for pat in SOURCE_PATTERNS), "Secret-shaped value or production address in image configuration")
        cfg = json.loads(config_raw)
        require((cfg["os"], cfg["architecture"]) == ("linux", "amd64"), "Wrong architecture")
        config = cfg["config"]
        labels = config["Labels"]
        require(labels["org.opencontainers.image.revision"] == REV and labels["io.doin.ci-run-number"] == "45" and labels["io.doin.compose-sha256"] == os.environ["COMPOSE_SHA"], "Release labels do not match")
        env = dict(pair.split("=", 1) for pair in config["Env"])
        require(set(env) == {"PATH", "NODE_VERSION", "YARN_VERSION", "NODE_ENV"} and env["NODE_ENV"] == "production", "Unexpected baked-in environment settings")
        require(config["User"] == "node" and config["WorkingDir"] == "/app/back-end" and config["Cmd"] == ["node", "src/server.js"] and set(config["ExposedPorts"]) == {"5000/tcp"}, "Unexpected runtime config")
        print(f"Config={m['config']['digest']} linux/amd64, user=node, port=5000; revision/CI 45/Compose labels match.")

        diffids = cfg["rootfs"]["diff_ids"]
        require(len(layers) == len(diffids), "Layer inventory mismatch")
        files, app_matches, base_matches, dependency_matches = collections.Counter(), 0, 0, 0
        vendor_flags, npm_cache = set(), {}
        packaged = json.loads(Path("back-end/package-lock.json").read_text())["packages"]
        final = {}
        for idx, (layer, diffid) in enumerate(zip(layers, diffids)):
            fetch_blob(layer, token, p)
            mt = layer["mediaType"]
            require(mt.endswith("+gzip") or mt.endswith(".gzip") or mt.endswith(".tar"), "Unexpected layer compression")
            decompress = gzip.open if mt.endswith(("gzip",)) else open
            with decompress(p, "rb") as raw_tar:
                require(hash_stream(raw_tar) == diffid, "Uncompressed layer ID mismatch")
            with tarfile.open(p, mode="r:*") as archive:
                for entry in archive:
                    name = entry.name.removeprefix("./").lstrip("/")
                    path = Path(name)
                    package = name.startswith("app/back-end/node_modules/")
                    is_base = idx < len(base)
                    own = not (package or is_base)
                    if not is_base and path.name.startswith(".wh."):
                        pref = str(path.parent)
                        gone = ".wh..wh..opq" == path.name
                        target = (pref + "/") if gone else str(path.parent / path.name.removeprefix(".wh."))
                        final = {n: v for n, v in final.items() if not (n == target or n.startswith(target if gone else target + "/"))}
                        continue
                    if not is_base and (entry.isfile() or entry.issym() or entry.islnk()):
                        if own and not re.match(r"^root/\.npm/", name):
                            filename = path.name.lower()
                            require(not (filename.startswith(".env") or filename in {".npmrc", ".netrc", "authorized_keys", "known_hosts", "config.json", "id_rsa", "id_ed25519"} or filename.endswith((".pem", ".key", ".pfx", ".p12"))), "Private-looking filename in an application layer")
                    if not entry.isfile():
                        continue
                    files["base" if is_base else "dependency" if package else "app"] += 1
                    with archive.extractfile(entry) as stream:
                        hit, private, sha = inspect_bytes(stream, own)
                    if hit:
                        if is_base:
                            base_matches += 1
                        elif package:
                            if npm_file_matches(name, sha, packaged, npm_cache):
                                dependency_matches += 1
                            else:
                                parts = path.parts[3:]
                                vendor_flags.add("/".join(parts[:2] if parts[0].startswith("@") else parts[:1]))
                        else:
                            app_matches += 1
                    if private:
                        app_matches += 1
                    if not is_base and not package and name.startswith("app/"):
                        final[name] = sha
        require(app_matches == 0, "An application-owned layer contains secret-shaped or private production material")
        require(not vendor_flags, "Unexplained dependency match (package names only): " + ", ".join(sorted(vendor_flags)))
        matched = 0
        for name, sha in final.items():
            path = Path(name.removeprefix("app/"))
            if name.startswith("app/back-end/"):
                require(path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == sha, "Shipped backend file differs from the exact CI checkout")
                matched += 1
        front = sum(n.startswith("app/front-end/dist/") for n in final)
        require(matched > 20 and front > 0, "App filesystem inventory incomplete")
        urls = registry_urls()
        print(f"Audit PASS: {len(layers)} verified layer blobs and diff IDs ({len(base)} exact public base layers); "
              f"{sum(files.values())} regular-file entries scanned ({files['app']} non-base/non-vendor); "
              f"{matched} shipped backend files match tested source, {front} frontend assets inspected; "
              f"{urls} public npm lockfile URLs; unexplained matches=0, exact public dependency pattern matches={dependency_matches}, public-base pattern matches={base_matches}.")
        (ROOT / "verified-image-config-id").write_text(m["config"]["digest"])


def compatible():
    digest = (ROOT / "verified-release-digest").read_text().strip()
    config_id = (ROOT / "verified-image-config-id").read_text().strip()
    require(DIGEST.fullmatch(digest) and DIGEST.fullmatch(config_id), "Invalid audit receipts")
    # Run only the real manager's pull/label checker with local test Docker credentials.
    # Never instantiate its production paths, SSH wrapper, state, switch or activation.
    loader = importlib.machinery.SourceFileLoader("release_verifier", "deployment/doin-release")
    spec = importlib.util.spec_from_loader(loader.name, loader)
    src = importlib.util.module_from_spec(spec)
    loader.exec_module(src)

    class TestPullOnly(src.ReleaseManager):
        def docker(self, *args, capture=True, timeout=20):
            require(args[0] in {"pull", "image"}, "Unexpected Docker operation")
            values = subprocess.check_output(
                ["/usr/bin/docker", "--host", "unix:///var/run/docker.sock", *args],
                text=True, timeout=timeout, cwd=self.root,
            )
            return values if capture else None

    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        manager = TestPullOnly(Path(tmp), Path("compose.yaml").resolve())
        compose = Path("compose.yaml").read_text()
        require(45 > int(os.environ["BASELINE_FLOOR"]), "Candidate sequence is not newer than the baseline")
        candidate = manager.pull(45, REV, digest, compose)
        # Docker's classic image store uses the config digest; the containerd
        # image store can use the manifest digest for this same verified image.
        require(candidate["image_id"] in {config_id, digest} and candidate["image"] == f"{IMAGE}@{digest}", "Docker image ID or pinned reference mismatch")
        print("Docker image ID uses the " + ("config" if candidate["image_id"] == config_id else "manifest") + " digest.")
        image = candidate["image"]
        info = subprocess.check_output(["docker", "image", "inspect", "--format", "{{.Os}}/{{.Architecture}} {{json .RepoDigests}}", image], text=True)
        require(info.startswith("linux/amd64 ") and image in json.loads(info.split(" ", 1)[1]), "Docker pull platform or exact RepoDigest mismatch")
        subprocess.run(["docker", "run", "--rm", "--network", "none", "--read-only", "--entrypoint", "/bin/sh",
                        image, "-ec", "test \"$(id -u)\" -ne 0 && test -r src/server.js && test -r ../front-end/dist/index.html"],
                       check=True, timeout=30)
    print("Docker digest pull, installed release manager's pull/label contract, native linux/amd64 and non-root file readability PASS. No app launched and no production access.")


if __name__ == "__main__":
    try:
        {"ci": git_ci_receipt, "preflight": preflight, "audit": audit, "compatible": compatible}[sys.argv[1]]()
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Registry/API request failed: HTTP {e.code}") from None
    except RuntimeError as e:
        raise SystemExit(str(e)) from None
