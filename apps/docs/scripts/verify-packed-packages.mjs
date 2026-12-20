import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { taggedPackageManifest } from "./tagged-package-manifest.mjs";

function targets(value) {
  if (typeof value === "string") {
    return [value];
  }
  if (value === null) {
    return [];
  }
  if (typeof value === "object") {
    return Object.values(value).flatMap(targets);
  }
  throw new Error("Invalid package entrypoint");
}

export async function verifyPackedPackages(packages, directory, root) {
  await Promise.all(
    Object.entries(packages).map(async ([name, record]) => {
      const tarball = join(directory, `efkit-${name.slice(7)}-${record.version}.tgz`);
      const bytes = await readFile(tarball);
      const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
      if (integrity !== record.integrity) {
        throw new Error(`Packed artifact integrity does not match: ${name}@${record.version}`);
      }
      const manifest = JSON.parse(
        execFileSync("tar", ["-xOf", tarball, "package/package.json"], { encoding: "utf8" }), // NOSONAR: developer toolchain, PATH is trusted
      );
      if (manifest.name !== name || manifest.version !== record.version) {
        throw new Error(`Packed artifact identity does not match: ${name}@${record.version}`);
      }
      const tagged = taggedPackageManifest(root, name, record.sourceTag);
      if (tagged.name !== name || tagged.version !== record.version) {
        throw new Error(`Tagged package identity does not match: ${name}@${record.version}`);
      }
      const field = name === "@efkit/create" ? "bin" : "exports";
      if (!tagged[field] || !isDeepStrictEqual(manifest[field], tagged[field])) {
        throw new Error(`Packed artifact ${field} do not match its tag: ${name}@${record.version}`);
      }
      const files = new Set(
        execFileSync("tar", ["-tf", tarball], { encoding: "utf8" }).split("\n"),
      ); // NOSONAR: developer toolchain, PATH is trusted
      for (const target of targets(tagged[field])) {
        const path = target.replace(/^\.\//, "");
        if (
          !path ||
          posix.isAbsolute(path) ||
          path.split("/").includes("..") ||
          path.includes("\\") ||
          path.includes("*") ||
          !files.has(`package/${path}`)
        ) {
          throw new Error(`Packed artifact is missing an exported file: ${name} ${target}`);
        }
      }
    }),
  );
}
