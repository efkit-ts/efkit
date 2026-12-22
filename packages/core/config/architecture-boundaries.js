import { defineArchitecture } from "@efkit/oxlint-plugin";
import { conventions } from "./architecture-conventions.js";

export function appBoundaries(overrides = {}) {
  return defineArchitecture({
    root: "src",
    dependencies: [
      {
        from: "modules/{module}/**",
        allow: ["modules/{module}/**", "infrastructure/**", "contracts/**", "config/**", "lib/**"],
        allowTypeOnly: ["generated/**"],
      },
      {
        from: "infrastructure/**",
        allow: ["infrastructure/**", "contracts/**", "config/**", "lib/**"],
      },
      { from: "contracts/**", allow: ["contracts/**"] },
      { from: "config/**", allow: ["config/**", "contracts/**", "lib/**"] },
      { from: "lib/**", allow: ["lib/**"] },
      {
        from: "modules/{module}/contracts/**",
        allow: ["modules/{module}/contracts/**", "contracts/**"],
      },
      { from: "**/lib/**", allow: ["**/lib/**"], allowTypeOnly: ["**/types/**"] },
    ],
    imports: {
      ...conventions.imports(),
      // The modules `@efkit/vite` generates for an application.
      generatedModules: ["virtual:efkit/"],
      rules: [...conventions.imports().rules, { from: "contracts/**", typeOnly: true }],
    },
    ...overrides,
  });
}
