import { defineArchitecture } from "@effex/oxlint-plugin";
import { conventions } from "./architecture-conventions.js";

export function packageArchitecture(overrides = {}) {
  return defineArchitecture({
    root: "src",
    locations: { allow: ["*.module.ts", "{folder}/**"], allowBarrels: true },
    naming: false,
    declarations: conventions.declarations(),
    dependencies: [{ from: "**/lib/**", allow: ["**/lib/**"], allowTypeOnly: ["**/types/**"] }],
    imports: conventions.imports(),
    ...overrides,
  });
}
