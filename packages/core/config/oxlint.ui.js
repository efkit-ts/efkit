import { uiArchitecture } from "./architecture.js";
import base from "./oxlint.js";

/** The lint profile of a UI application: the app profile with the framework's module layout. */
export function uiProfile(framework) {
  return {
    ...base,
    env: { node: true },
    rules: {
      ...base.rules,
      "efkit/architecture": ["error", uiArchitecture(framework)],
      // Warn when a relative import climbs more than two directories; use an alias instead.
      "efkit/relative-module-imports": ["warn", { root: "src" }],
    },
  };
}
