import { packageArchitecture } from "./architecture.js";
import base from "./oxlint.js";

export default {
  ...base,
  env: { node: false },
  rules: {
    ...base.rules,
    "effex/architecture": ["error", packageArchitecture()],
  },
};
