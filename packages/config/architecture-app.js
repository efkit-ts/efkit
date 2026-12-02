import { defineArchitecture } from "@effex/oxlint-plugin";
import { appBoundaries } from "./architecture-boundaries.js";
import { conventions } from "./architecture-conventions.js";
import { cleanModules } from "./architecture-modules.js";

export function appArchitecture(overrides = {}) {
  const boundaries = appBoundaries();
  const clean = cleanModules();
  return defineArchitecture({
    root: "src",
    locations: {
      allow: [
        "app.ts",
        "main.ts",
        "cli.ts",
        "contracts/**",
        "config/**",
        "generated/**",
        "lib/**",
        "infrastructure/*/**",
        "modules/*/*.module.ts",
        "modules/*/index.ts",
        "modules/*/domain/**",
        "modules/*/application/**",
        "modules/*/infrastructure/**",
        "modules/*/presentation/**",
        "modules/*/contracts/**",
        "modules/*/lib/**",
      ],
    },
    naming: [
      { files: "modules/{module}/*.ts", match: "{module}.module.ts", allowBarrels: true },
      { files: "infrastructure/{module}/*.ts", match: "{module}.module.ts", allowBarrels: true },
      { files: "lib/**/*.ts", match: "*.lib.ts", allowBarrels: true },
      ...conventions.naming("modules/{module}/"),
      ...conventions.naming("infrastructure/{module}/"),
      ...conventions.naming().filter((rule) => rule.files.includes("/contracts/")),
    ],
    declarations: conventions.declarations(),
    dependencies: [...boundaries.dependencies, ...clean.dependencies],
    imports: {
      ...boundaries.imports,
      rules: [...boundaries.imports.rules, ...clean.imports.rules],
    },
    ...overrides,
  });
}
