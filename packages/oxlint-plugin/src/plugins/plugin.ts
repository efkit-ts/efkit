import { eslintCompatPlugin } from "@oxlint/plugins";
import architecture from "../rules/architecture.js";
import cleanArchitecture from "../rules/clean-architecture.js";
import folderConvention from "../rules/folder-convention.js";
import oneExportPerFile from "../rules/one-export-per-file.js";

export default eslintCompatPlugin({
  meta: { name: "@efkit/oxlint-plugin" },
  rules: {
    architecture,
    "one-export-per-file": oneExportPerFile,
    "clean-architecture": cleanArchitecture,
    "folder-convention": folderConvention,
  },
});
