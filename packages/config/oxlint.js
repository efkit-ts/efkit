import { fileURLToPath } from "node:url";
import base from "./oxlint-base.json" with { type: "json" };

export default {
  ...base,
  jsPlugins: [
    { name: "efkit", specifier: fileURLToPath(import.meta.resolve("@efkit/oxlint-plugin")) },
  ],
};
