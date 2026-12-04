import { appArchitecture } from "./architecture.js";
import base from "./oxlint.js";

export default {
  ...base,
  env: { node: true },
  rules: {
    ...base.rules,
    "efkit/architecture": ["error", appArchitecture()],
  },
};
