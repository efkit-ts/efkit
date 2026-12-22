import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { docsAssembly } from "./docs-assembly.mjs";
import { addLegacyVersionMenu } from "./docs-version-menu.mjs";
import { listReleases } from "./github-releases.mjs";

const {
  GITHUB_REPOSITORY: repository,
  GITHUB_TOKEN: token,
  DOCS_OUTPUT: output,
  EFKIT_DOCS_BASE: base,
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

const releases = await listReleases(repository, token);

const policy = JSON.parse(await readFile(".github/docs-archive.json", "utf8"));
if (!policy || !Array.isArray(policy.excludedMajors)) {
  throw new Error("Invalid documentation archive policy");
}
const snapshots = docsAssembly.select(releases, policy.excludedMajors);
const landing = docsAssembly.landing(snapshots, base);
await mkdir(output);
const temporary = await mkdtemp(path.join(tmpdir(), "efkit-docs-assembly-"));
try {
  await Promise.all(
    snapshots.map(async (snapshot) => {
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
      const names = execFileSync(
        "tar", // NOSONAR: developer toolchain, PATH is trusted
        ["-tzf", archive],
        {
          encoding: "utf8",
          maxBuffer: 128 * 1024 * 1024,
        },
      )
        .split("\n")
        .filter(Boolean);
      if (
        names.some(
          (name) => name.startsWith("/") || name.includes("\\") || name.split("/").includes(".."),
        )
      ) {
        throw new Error(`Unsafe documentation archive for ${snapshot.version}`);
      }
      const details = execFileSync(
        "tar", // NOSONAR: developer toolchain, PATH is trusted
        ["-tvzf", archive],
        {
          encoding: "utf8",
          maxBuffer: 128 * 1024 * 1024,
        },
      );
      if (details.split("\n").some((line) => line && !["-", "d"].includes(line[0]))) {
        throw new Error(`Unsupported documentation archive entry for ${snapshot.version}`);
      }
      const target = path.join(output, snapshot.slug);
      await mkdir(target);
      execFileSync("tar", ["-xzf", archive, "-C", target], { stdio: "inherit" }); // NOSONAR: developer toolchain, PATH is trusted
    }),
  );
  await Promise.all(
    snapshots.map(async (snapshot) => {
      snapshot.pages = await pages(path.join(output, snapshot.slug));
    }),
  );
  if (snapshots.length > 1) {
    await Promise.all(
      snapshots.flatMap((snapshot) =>
        [...snapshot.pages].map(async ([route, file]) => {
          const html = await readFile(file, "utf8");
          const updated = addLegacyVersionMenu(html, base, snapshot, route, snapshots);
          if (updated !== html) {
            await writeFile(file, updated);
          }
        }),
      ),
    );
  }
  await writeFile(
    path.join(output, "versions.json"),
    `${JSON.stringify(docsAssembly.manifest(snapshots))}\n`,
  );
  await writeFile(path.join(output, "index.html"), landing);
  const assembled = snapshots.map((snapshot) => `${snapshot.slug}=${snapshot.version}`).join(", ");
  console.log(`Assembled ${assembled}`);
} finally {
  await rm(temporary, { recursive: true, force: true });
}

function route(root, file) {
  const relative = path.relative(root, file).split(path.sep).join("/");
  if (relative === "index.html") {
    return "";
  }
  return relative.endsWith("/index.html") ? relative.slice(0, -"index.html".length) : relative;
}

async function pages(root, directory = root) {
  const entries = await readdir(directory, { withFileTypes: true });
  const parts = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        return [...(await pages(root, file))];
      }
      if (entry.isFile() && entry.name.endsWith(".html")) {
        return [[route(root, file), file]];
      }
      return [];
    }),
  );
  return new Map(parts.flat());
}
