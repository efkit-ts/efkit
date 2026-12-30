import { defineArchitecture } from "@efkit/oxlint-plugin";
import { appBoundaries } from "./architecture-boundaries.js";
import { conventions } from "./architecture-conventions.js";

const owned = [
  "modules/{module}/components/**",
  "modules/{module}/pages/**",
  "modules/{module}/layouts/**",
  "modules/{module}/slots/**",
  "modules/{module}/hooks/**",
  "modules/{module}/tracks/**",
  "modules/{module}/atoms/**",
  "modules/{module}/client/**",
];

const neutral = [
  "modules/{module}/contracts/**",
  "modules/{module}/lib/**",
  "contracts/**",
  "config/**",
  "lib/**",
  "shared/**",
];

const domainSuffixes = ["entity", "repository", "service", "type"];

function moduleNaming() {
  return conventions.naming("modules/{module}/").map((rule) => {
    if (rule.files === "modules/{module}/**/{kind}/*.ts") {
      return {
        ...rule,
        ignore: [
          ...(rule.ignore ?? []),
          "modules/{module}/domain/**",
          "modules/{module}/client/forms/**",
          "modules/{module}/client/hooks/**",
        ],
      };
    }
    return rule;
  });
}

function domainNaming() {
  return domainSuffixes.map((suffix) => ({
    files: "modules/{module}/domain/*.ts",
    match: `*.${suffix}.ts`,
    ignore: domainSuffixes
      .filter((other) => other !== suffix)
      .map((other) => `modules/{module}/domain/*.${other}.ts`),
    allowBarrels: true,
  }));
}

/**
 * A basic modular application: isolated feature modules with the existing app-side folders and a
 * flat `domain/` folder per module. Domain files may use any library (including MikroORM), but
 * must not depend on the module's app side. Handlers orchestrate app and domain services.
 */
export function basicModular(overrides = {}) {
  const boundaries = appBoundaries();
  const plain = { from: "modules/{module}/**", ignore: [...owned, "modules/{module}/*.ts"] };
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
        "shared/**",
        "assets/**",
        "modules/*/*.module.ts",
        "modules/*/index.ts",
        "modules/*/contracts/**",
        "modules/*/lib/**",
        "modules/*/*/*.ts",
        "modules/*/*/*.tsx",
        "modules/*/*/*.tsrx",
        "modules/*/client/*/*.ts",
        "modules/*/client/*/*.tsx",
        "modules/*/client/*/*.tsrx",
      ],
    },
    naming: [
      { files: "modules/{module}/*.ts", match: "{module}.module.ts", allowBarrels: true },
      { files: "lib/**/*.ts", match: "*.lib.ts", allowBarrels: true },
      { files: "shared/lib/**/*.ts", match: "*.lib.ts", allowBarrels: true },
      ...moduleNaming(),
      ...domainNaming(),
      { files: "modules/{module}/client/forms/*.ts", match: "*.form.ts", allowBarrels: true },
      { files: "modules/{module}/client/hooks/*.ts", match: "*.hook.ts", allowBarrels: true },
      ...conventions.naming("shared/"),
      ...conventions.naming().filter((rule) => rule.files.includes("/contracts/")),
    ],
    declarations: conventions.declarations(),
    dependencies: [
      ...shared,
      { from: "shared/**", allow: ["shared/**", "config/**", "lib/**", "contracts/**"] },
      {
        from: "modules/{module}/domain/**",
        allow: ["modules/{module}/domain/**", ...neutral],
      },
      {
        from: "modules/{module}/client/**",
        allow: [
          "modules/{module}/client/**",
          "modules/{module}/contracts/**",
          "shared/**",
          "assets/**",
          "config/**",
          "lib/**",
        ],
      },
      { ...plain, deny: owned },
    ],
    imports: boundaries.imports,
    ...overrides,
  });
}
