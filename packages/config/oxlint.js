import { fileURLToPath } from "node:url";
import base from "./oxlint-base.json" with { type: "json" };

export default {
  ...base,
  jsPlugins: [
    { name: "effex", specifier: fileURLToPath(import.meta.resolve("@effex/oxlint-plugin")) },
  ],
};
