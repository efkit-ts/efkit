// Installs every publishable tarball from a release plan into a fresh project
// through a throwaway local registry, then checks that each planned package is installed.
// A package's own dependencies resolve through the registry, so internal `@efkit` ranges
// must be answered from this build rather than from npm.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

const planFile = process.argv[2];
if (!planFile) {
  console.error("usage: node scripts/smoke-publish.mjs <publish-plan.json>");
  process.exit(2);
}

const planDir = path.dirname(path.resolve(planFile));
const plan = JSON.parse(await readFile(planFile, "utf8"));
const entries = plan.plan.flat().filter((entry) => entry.kind === "publish");
if (entries.length === 0) {
  fail("publish plan has no publish entries");
}

const integrity = (algorithm, body) =>
  `${algorithm}-${createHash(algorithm).update(body).digest("base64")}`;

const packages = await Promise.all(
  entries.map(async (entry) => {
    const file = path.resolve(planDir, entry.tarball.path);
    const body = await readFile(file).catch(() =>
      fail(`tarball ${entry.tarball.path} listed for ${entry.name} is missing next to the plan`),
    );
    const manifest = JSON.parse(
      execFileSync("tar", ["-xzOf", file, "package/package.json"], { maxBuffer: 16 * 1024 * 1024 }), // NOSONAR: developer toolchain, PATH is trusted
    );
    if (manifest.name !== entry.name || manifest.version !== entry.version) {
      fail(`tarball ${path.basename(file)} does not match its plan entry`);
    }
    const [algorithm, digest] = String(entry.tarball.integrity ?? "").split("-");
    if (!algorithm || !digest) {
      fail(`plan entry for ${entry.name} has no tarball integrity`);
    }
    if (integrity(algorithm, body) !== entry.tarball.integrity) {
      fail(`tarball ${path.basename(file)} does not match its planned integrity`);
    }
    return { entry, file, body, manifest };
  }),
);

function serve() {
  let base = "";
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (pathname.startsWith("/tarballs/")) {
      const pkg = packages.find((p) => path.basename(p.file) === pathname.slice(10));
      if (!pkg) {
        return send(res, 404, "{}");
      }
      res.writeHead(200, { "content-type": "application/octet-stream" });
      return res.end(pkg.body);
    }
    const name = decodeURIComponent(pathname.slice(1));
    const pkg = packages.find((p) => p.manifest.name === name);
    let upstream;
    try {
      const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}`, {
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 404) {
        if (!pkg) {
          return send(res, 404, '{"error":"not found"}');
        }
        upstream = { name, "dist-tags": {}, versions: {} };
      } else if (!response.ok) {
        throw new Error(`npm returned HTTP ${response.status} for ${name}`);
      } else {
        upstream = await response.json();
      }
    } catch (error) {
      console.error(`smoke-publish: registry lookup failed: ${error.message}`);
      return send(res, 502, '{"error":"upstream registry lookup failed"}');
    }
    if (!pkg) {
      return send(res, 200, JSON.stringify(upstream));
    }
    const existing = upstream.versions?.[pkg.manifest.version];
    if (existing && existing.dist?.integrity !== integrity("sha512", pkg.body)) {
      console.error(`smoke-publish: ${name}@${pkg.manifest.version} differs from npm`);
      return send(res, 409, '{"error":"published version differs from tarball"}');
    }
    console.log(`smoke-publish: registry served ${name}`);
    send(
      res,
      200,
      JSON.stringify({
        ...upstream,
        name: pkg.manifest.name,
        "dist-tags": { ...upstream["dist-tags"], [pkg.entry.tag]: pkg.manifest.version },
        versions: {
          ...upstream.versions,
          [pkg.manifest.version]: {
            ...pkg.manifest,
            dist: {
              tarball: `http://${base}/tarballs/${path.basename(pkg.file)}`,
              integrity: integrity("sha512", pkg.body),
            },
          },
        },
      }),
    );
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      // The registry must not keep the process alive after the install has finished.
      server.unref();
      base = `127.0.0.1:${server.address().port}`;
      resolve(base);
    });
  });
}

// Unchanged Efkit versions and external dependencies resolve from npm.

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body);
}

const annotate = (text) => text.replaceAll("%", "%25").replaceAll("\n", "%0A");

let project;

function fail(message) {
  console.error(`smoke-publish: ${message}`);
  if (project) {
    rmSync(project, { recursive: true, force: true });
  }
  process.exit(1);
}

const base = await serve();
project = await mkdtemp(path.join(tmpdir(), "efkit-smoke-"));
try {
  const dependencies = Object.fromEntries(
    packages.map((pkg) => [pkg.manifest.name, pkg.manifest.version]),
  );
  await writeFile(
    path.join(project, "package.json"),
    JSON.stringify({ name: "efkit-smoke", private: true, dependencies }, null, 2),
  );
  // `spawnSync` would freeze this process and with it the registry the child installs from,
  // so the install runs detached from the event loop and is awaited instead.
  const result = await new Promise((resolve) => {
    const child = spawn(
      "pnpm", // NOSONAR: developer toolchain, PATH is trusted
      [
        "install",
        "--ignore-workspace",
        "--ignore-scripts",
        "--reporter=append-only",
        "--config.blockExoticSubdeps=false",
        `--config.@efkit:registry=http://${base}`,
      ],
      {
        cwd: project,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, CI: "true" },
      },
    );
    // The install can run for many minutes on a cold cache. Stream it so the log shows
    // progress instead of silence, and keep a copy to report with a failure.
    let output = "";
    const take = (stream, target) =>
      stream.on("data", (chunk) => {
        output += chunk;
        target.write(chunk);
      });
    take(child.stdout, process.stdout);
    take(child.stderr, process.stderr);
    // A stalled install must fail with its last output, not run into the job timeout.
    // pnpm's own children can hold the pipes open, so the whole process group is killed
    // and the result is settled without waiting for `close`.
    const limit = Number(process.env.SMOKE_INSTALL_TIMEOUT_MS ?? 600_000);
    const timer = setTimeout(() => {
      const processes = spawnSync("ps", ["-eo", "pid,ppid,etime,args"], { encoding: "utf8" }) // NOSONAR: developer toolchain, PATH is trusted
        .stdout.split("\n")
        .filter((line) => /git|ssh|pnpm|node/.test(line))
        .slice(0, 12)
        .join("\n");
      const tail = output.trim().split("\n").slice(-8).join("\n");
      const details = annotate(`${tail}\n--\n${processes}`);
      console.log(`::error::pnpm install exceeded ${limit / 1000}s.%0A${details}`);
      if (child.pid) {
        process.kill(-child.pid, "SIGKILL");
      }
      resolve({ status: 1, stdout: output, stderr: "" });
    }, limit);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ status: code, stdout: output, stderr: "" });
    });
  });
  if (result.status !== 0) {
    fail("installing the packed tarballs failed");
  }

  const installed = packages.filter((pkg) =>
    existsSync(path.join(project, "node_modules", pkg.manifest.name, "package.json")),
  );
  const missing = packages
    .filter((pkg) => !installed.includes(pkg))
    .map((pkg) => pkg.manifest.name);
  if (missing.length > 0) {
    fail(`not installed: ${missing.join(", ")}`);
  }
  console.log(
    `smoke-publish: ${installed.length} of ${packages.length} planned packages installed from tarballs`,
  );
} finally {
  await rm(project, { recursive: true, force: true });
}
