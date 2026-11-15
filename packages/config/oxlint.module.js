import base from "./oxlint.js";
import { packageArchitecture } from "./architecture.js";

export default {
  ...base,
  env: { node: false },
  rules: {
    ...base.rules,
    "effex/architecture": ["error", packageArchitecture()],
  },
};
