import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { docsAssembly } from "./docs-assembly.mjs";

const {
  GITHUB_REPOSITORY: repository,
  GITHUB_TOKEN: token,
  DOCS_OUTPUT: output,
  EFKIT_DOCS_BASE: base,
  DOCS_NEXT_DIR: developmentDirectory,
} = process.env;
if (
  !repository ||
  !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
  !token ||
  !output ||
  !base
) {
  throw new Error("GITHUB_REPOSITORY, GITHUB_TOKEN, DOCS_OUTPUT and EFKIT_DOCS_BASE are required");
}

const releases = [];
for (let page = 1; ; page++) {
  const response = await fetch(
    `https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) {
    throw new Error(`Could not list GitHub releases: HTTP ${response.status}`);
  }
  const batch = await response.json();
  if (!Array.isArray(batch)) {
    throw new Error("Invalid GitHub releases response");
  }
  releases.push(...batch);
  if (batch.length < 100) {
    break;
  }
}

const policy = JSON.parse(await readFile(".github/docs-archive.json", "utf8"));
if (!policy || !Array.isArray(policy.excludedMajors)) {
  throw new Error("Invalid documentation archive policy");
}
// A directory with the branch's own build replaces the alpha release for /next/.
const snapshots = docsAssembly.select(
  releases,
  policy.excludedMajors,
  developmentDirectory ? "next" : undefined,
);
await mkdir(output);
const temporary = await mkdtemp(path.join(tmpdir(), "efkit-docs-assembly-"));
try {
  for (const snapshot of snapshots) {
    if (snapshot.development) {
      await cp(developmentDirectory, path.join(output, snapshot.slug), { recursive: true });
      continue;
    }
    const url = new URL(snapshot.asset.browser_download_url);
    if (
      url.origin !== "https://github.com" ||
      !url.pathname.startsWith(`/${repository}/releases/download/`)
    ) {
      throw new Error(`Invalid documentation asset URL for ${snapshot.version}`);
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok || !response.body) {
      throw new Error(
        `Could not download documentation for ${snapshot.version}: HTTP ${response.status}`,
      );
    }
    const archive = path.join(temporary, `${snapshot.slug}.tar.gz`);
    const digest = createHash("sha256");
    await pipeline(
      Readable.fromWeb(response.body),
      new Transform({
        transform(chunk, _encoding, callback) {
          digest.update(chunk);
          callback(null, chunk);
        },
      }),
      createWriteStream(archive),
    );
    if (`sha256:${digest.digest("hex")}` !== snapshot.asset.digest) {
      throw new Error(`Documentation asset integrity failed for ${snapshot.version}`);
    }
    const names = execFileSync("tar", ["-tzf", archive], {
      encoding: "utf8",
      maxBuffer: 128 * 1024 * 1024,
    })
      .split("\n")
      .filter(Boolean);
    if (
      names.some(
        (name) => name.startsWith("/") || name.includes("\\") || name.split("/").includes(".."),
      )
    ) {
      throw new Error(`Unsafe documentation archive for ${snapshot.version}`);
    }
    const details = execFileSync("tar", ["-tvzf", archive], {
      encoding: "utf8",
      maxBuffer: 128 * 1024 * 1024,
    });
    if (details.split("\n").some((line) => line && !["-", "d"].includes(line[0]))) {
      throw new Error(`Unsupported documentation archive entry for ${snapshot.version}`);
    }
    const target = path.join(output, snapshot.slug);
    await mkdir(target);
    execFileSync("tar", ["-xzf", archive, "-C", target], { stdio: "inherit" });
  }
  for (const snapshot of snapshots) {
    snapshot.pages = await pages(path.join(output, snapshot.slug));
  }
  for (const snapshot of snapshots) {
    const root = path.join(output, snapshot.slug);
    await decorate(root, root, snapshot);
  }
  await writeFile(path.join(output, "index.html"), docsAssembly.landing(snapshots, base));
  console.log(
    `Assembled ${snapshots.map((snapshot) => `${snapshot.slug}=${snapshot.version}`).join(", ")}`,
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}

function route(root, file) {
  const relative = path.relative(root, file).split(path.sep).join("/");
  return relative === "index.html"
    ? ""
    : relative.endsWith("/index.html")
      ? relative.slice(0, -"index.html".length)
      : relative;
}

async function pages(root, directory = root, found = new Set()) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await pages(root, file, found);
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      found.add(route(root, file));
    }
  }
  return found;
}

async function decorate(root, directory, snapshot) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await decorate(root, file, snapshot);
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      await writeFile(
        file,
        docsAssembly.navigation(
          await readFile(file, "utf8"),
          snapshot,
          snapshots,
          base,
          route(root, file),
        ),
      );
    }
  }
}
