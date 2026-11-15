import base from "./oxlint.js";
import { appArchitecture } from "./architecture.js";

export default {
  ...base,
  env: { node: true },
  rules: {
    ...base.rules,
    "effex/architecture": ["error", appArchitecture()],
  },
};
