import type { Dependency, Layer, Location, Violation } from "../types/architecture.js";
import { architecture } from "../contracts/consts/architecture.js";
import { locate } from "./locate.js";

function matches(specifier: string, pattern: string): boolean {
  return pattern.endsWith("/*")
    ? specifier === pattern.slice(0, -2) || specifier.startsWith(pattern.slice(0, -1))
    : specifier === pattern || specifier.startsWith(`${pattern}/`);
}

function checkLocal(
  dependency: Dependency,
  source: Location | undefined,
  target: string,
): Violation | undefined {
  const destination = locate(target, dependency.layout);
  if (source?.root === undefined || source.root !== destination?.root) {
    return {
      messageId: "sourceBoundary",
      reason: "Use another package's public exports, not relative source paths",
    };
  }
  return checkLocalDirection(dependency, source, destination);
}

function checkLocalDirection(
  dependency: Dependency,
  source: Location,
  destination: Location,
): Violation | undefined {
  const sameModule =
    source.module === destination.module && source.moduleKind === destination.moduleKind;
  if (
    source.layer === "lib" &&
    (destination.layer !== "lib" || (!sameModule && destination.module !== undefined))
  ) {
    return {
      messageId: "direction",
      reason: "lib must not depend on application or module code",
    };
  }
  if (dependency.layout === "app" && destination.module && !sameModule) {
    const infrastructureImport =
      destination.moduleKind === "infrastructure" &&
      (source.moduleKind === "feature" || source.moduleKind === "infrastructure");
    if (source.path !== "app.ts" && source.path !== "main.ts" && !infrastructureImport) {
      return {
        messageId: "moduleBoundary",
        reason: "Modules and shared code must not depend on another module",
      };
    }
    if (!destination.layer) {
      return;
    }
  }
  return checkLocalRemaining(dependency, source, destination, sameModule);
}

function checkLocalRemaining(
  dependency: Dependency,
  source: Location,
  destination: Location,
  sameModule: boolean,
): Violation | undefined {
  if (
    source.module &&
    !destination.module &&
    !destination.shared &&
    destination.layer !== "lib" &&
    !(dependency.layout === "app" && destination.layer === "infrastructure")
  ) {
    return {
      messageId: "moduleBoundary",
      reason: "Modules may only use app contracts, config or lib outside their own module",
    };
  }
  if (source.shared && !destination.shared && destination.layer !== "lib") {
    return {
      messageId: "direction",
      reason: `${source.shared} must not depend on application or module code`,
    };
  }
  if (source.shared === "contracts" && destination.shared !== "contracts") {
    return { messageId: "direction", reason: "contracts may only depend on other app contracts" };
  }
  if (
    dependency.layout === "app" &&
    source.module &&
    destination.module &&
    (sameModule || destination.moduleKind === "infrastructure")
  ) {
    return;
  }
  if (source.path === "main.ts" && /^app(?:\.[cm]?[jt]s)?$/.test(destination.path)) {
    return;
  }
  return checkLayerDirection(source, destination);
}

function checkLayerDirection(source: Location, destination: Location): Violation | undefined {
  if (!destination.layer && !destination.shared) {
    return {
      messageId: "privateImport",
      reason: "Import a concrete layer, not your package entrypoint",
    };
  }
  if (source.path === "contracts.ts" && destination.layer !== "domain") {
    return {
      messageId: "direction",
      reason: "Public contracts may only expose the domain layer",
    };
  }
  if (!source.layer || destination.shared) {
    return;
  }
  const allowed: readonly Layer[] = architecture[source.layer];
  if (!destination.layer || !allowed.includes(destination.layer)) {
    return {
      messageId: "direction",
      reason: `${source.layer} must not depend on ${destination.layer ?? "app code"}`,
    };
  }
}

function checkExternal(dependency: Dependency, specifier: string): Violation | undefined {
  if (
    /\/(?:src|dist|domain|application|infrastructure|interface|modules|lib)(?:\/|$)/.test(specifier)
  ) {
    return {
      messageId: "privateImport",
      reason: "Package implementation paths are private; use a public entrypoint",
    };
  }

  if (dependency.ownPackage && matches(specifier, dependency.ownPackage)) {
    return { messageId: "selfImport", reason: "Use relative imports within your own package" };
  }
  if (dependency.declaredPackages && !specifier.startsWith("node:")) {
    const packageName = specifier.startsWith("@")
      ? specifier.split("/").slice(0, 2).join("/")
      : specifier.split("/")[0];
    if (packageName && !dependency.declaredPackages.includes(packageName)) {
      return {
        messageId: "undeclared",
        reason: `${packageName} is not a declared package dependency`,
      };
    }
  }
}

export function checkDependency(dependency: Dependency): Violation | undefined {
  const source = locate(dependency.filename, dependency.layout);
  const { specifier, target } = dependency;
  if (source?.layer === "lib" && matches(specifier, "@effex/*")) {
    return { messageId: "forbidden", reason: "lib must not depend on Effex packages" };
  }
  if (dependency.forbiddenPackages.some((pattern) => matches(specifier, pattern))) {
    return { messageId: "forbidden", reason: `${specifier} is forbidden in this package` };
  }
  if (specifier.startsWith("#") || specifier.startsWith("/")) {
    return {
      messageId: "unverifiable",
      reason: "Use relative layer imports or declared public packages",
    };
  }
  return target ? checkLocal(dependency, source, target) : checkExternal(dependency, specifier);
}
