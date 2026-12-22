import { defineArchitecture } from "@efkit/oxlint-plugin";
import { appBoundaries } from "./architecture-boundaries.js";
import { conventions } from "./architecture-conventions.js";

/**
 * What each UI framework owns, decided here and not by the application: the folders of a module
 * that are written for the framework, and the packages only they may import. Every other folder
 * of a module is plain code that any framework, or none, can wire.
 */
const frameworks = {
  ripple: {
    kinds: ["components", "pages", "layouts", "slots", "hooks", "tracks", "atoms"],
    packages: ["ripple", "ripple/**", "@efkit/ui-platform-ripple", "@efkit/ui-platform-ripple/**"],
  },
  react: {
    kinds: ["components", "pages", "layouts", "slots", "hooks"],
    packages: [
      "react",
      "react/**",
      "react-dom",
      "react-dom/**",
      "@efkit/ui-platform-react",
      "@efkit/ui-platform-react/**",
    ],
  },
};

/**
 * A UI application: `src/modules/<name>/<kind>/`, one folder level per kind and no layers. A
 * framework's own kinds may use the module's other kinds; the rest cannot import them, or the
 * framework's packages. Feature modules stay isolated from one another.
 */
export function uiArchitecture(framework, overrides = {}) {
  const owned = frameworks[framework];
  if (!owned) {
    throw new Error(
      `uiArchitecture: unknown framework "${framework}"; known: ${Object.keys(frameworks).join(", ")}`,
    );
  }
  const boundaries = appBoundaries();
  const own = owned.kinds.map((kind) => `modules/{module}/${kind}/**`);
  const plain = { from: "modules/{module}/**", ignore: [...own, "modules/{module}/*.ts"] };
  // What several modules use, written for the framework or not: shared kinds follow the same
  // names, and a component places the images and styles an import names.
  const shared = boundaries.dependencies.map((dependency) =>
    dependency.from === "modules/{module}/**"
      ? { ...dependency, allow: [...dependency.allow, "shared/**", "assets/**"] }
      : dependency,
  );
  return defineArchitecture({
    root: "src",
    locations: {
      allow: [
        "app.ts",
        "main.ts",
        "cli.ts",
        "client.ts",
        "contracts/**",
        "config/**",
        "generated/**",
        "lib/**",
        "infrastructure/*/**",
        // What several modules use, and the files an import names: styles, images, icons.
        "shared/**",
        "assets/**",
        "modules/*/*.module.ts",
        "modules/*/index.ts",
        "modules/*/contracts/**",
        "modules/*/lib/**",
        // One folder per kind: a kind does not nest. A React component is a `.tsx` file.
        "modules/*/*/*.ts",
        "modules/*/*/*.tsx",
      ],
    },
    naming: [
      { files: "modules/{module}/*.ts", match: "{module}.module.ts", allowBarrels: true },
      { files: "lib/**/*.ts", match: "*.lib.ts", allowBarrels: true },
      { files: "shared/lib/**/*.ts", match: "*.lib.ts", allowBarrels: true },
      ...conventions.naming("modules/{module}/"),
      ...conventions.naming("shared/"),
      ...conventions.naming().filter((rule) => rule.files.includes("/contracts/")),
    ],
    declarations: conventions.declarations(),
    dependencies: [
      ...shared,
      { from: "shared/**", allow: ["shared/**", "config/**", "lib/**", "contracts/**"] },
      { ...plain, deny: own },
    ],
    imports: {
      ...boundaries.imports,
      rules: [...boundaries.imports.rules, { ...plain, deny: owned.packages }],
    },
    ...overrides,
  });
}
