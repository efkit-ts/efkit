import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { valid } from "semver";
import { packageDirectories } from "../../../scripts/package-directories.mjs";
import { validateCheckout } from "./validate-checkout.mjs";
import { verifyPackedPackages } from "./verify-packed-packages.mjs";

async function declarationFiles(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const parts = await Promise.all(
    entries.map(async (entry) => {
      const name = path.posix.join(prefix, entry.name);
      if (entry.isDirectory()) {
        return declarationFiles(path.join(directory, entry.name), name);
      }
      if (entry.isFile() && /\.d\.(?:ts|mts|cts)$/.test(entry.name)) {
        return [name];
      }
      return [];
    }),
  );
  return parts.flat();
}

export async function verifyReleaseSnapshot(root, version, directory, references) {
  if (!directory || valid(version) !== version || version.includes("+")) {
    throw new Error("A valid release version and packed-artifact directory are required");
  }
  const tag = `v${version}`;
  validateCheckout(root, tag);
  const directories = packageDirectories(path.join(root, "packages"));
  const plan = JSON.parse(await readFile(path.join(directory, "publish-plan.json"), "utf8"));
  if (!Array.isArray(plan.plan) || !plan.plan.every(Array.isArray) || plan.release !== version) {
    throw new Error("The release plan does not match the documentation version");
  }
  const entries = plan.plan.flat();
  const names = new Set(references.map((reference) => reference.name));
  if (
    entries.length !== names.size ||
    entries.some(
      (entry) =>
        entry.kind !== "publish" ||
        entry.version !== version ||
        !names.delete(entry.name) ||
        entry.tarball?.path !== `efkit-${entry.name.slice(7)}-${version}.tgz`,
    ) ||
    names.size
  ) {
    throw new Error("The release plan does not cover the documented packages");
  }
  const packages = Object.fromEntries(
    entries.map((entry) => [
      entry.name,
      { version, sourceTag: tag, integrity: entry.tarball.integrity },
    ]),
  );
  await verifyPackedPackages(packages, directory, root);

  await Promise.all(
    references.map(async (reference) => {
      const entry = entries.find((candidate) => candidate.name === reference.name);
      const tarball = path.join(directory, entry.tarball.path);
      const archive = execFileSync("tar", ["-tf", tarball], { encoding: "utf8" }).split("\n"); // NOSONAR: developer toolchain, PATH is trusted
      const declarations = archive
        .filter((name) => /^package\/[^\\]*\.d\.(?:ts|mts|cts)$/.test(name))
        .map((name) => name.slice("package/".length));
      if (declarations.some((name) => name.split("/").includes(".."))) {
        throw new Error(`Invalid declaration path in ${reference.name}`);
      }
      const packageRoot =
        reference.name === "@efkit/create"
          ? path.join(root, "apps/efkit")
          : path.join(root, "packages", directories[reference.name.slice(7)]);
      await Promise.all(
        declarations.map(async (name) => {
          const packed = execFileSync("tar", ["-xOf", tarball, `package/${name}`]); // NOSONAR: developer toolchain, PATH is trusted
          const built = await readFile(path.join(packageRoot, name));
          if (!packed.equals(built)) {
            throw new Error(
              `Reference declaration differs from the packed artifact: ${reference.name}/${name}`,
            );
          }
        }),
      );
      const declared = reference.entrypoints
        .filter((item) => item.kind === "declaration")
        .map((item) =>
          path.relative(packageRoot, path.resolve(root, "apps/docs", item.declaration)),
        );
      if (declared.some((name) => !declarations.includes(name.split(path.sep).join("/")))) {
        throw new Error(
          `A reference declaration is absent from the packed artifact: ${reference.name}`,
        );
      }
      if (reference.name !== "@efkit/create" && reference.name !== "@efkit/config") {
        const local = await declarationFiles(path.join(packageRoot, "dist"));
        if (local.some((name) => !declarations.includes(`dist/${name}`))) {
          throw new Error(
            `A built declaration is absent from the packed artifact: ${reference.name}`,
          );
        }
      }
    }),
  );
}
