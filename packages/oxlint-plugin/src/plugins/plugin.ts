import { eslintCompatPlugin } from "@oxlint/plugins";
import oneExportPerFile from "../rules/one-export-per-file.js";
import cleanArchitecture from "../rules/clean-architecture.js";
import folderConvention from "../rules/folder-convention.js";
import architecture from "../rules/architecture.js";

export default eslintCompatPlugin({
  meta: { name: "@effex/oxlint-plugin" },
  rules: {
    architecture,
    "one-export-per-file": oneExportPerFile,
    "clean-architecture": cleanArchitecture,
    "folder-convention": folderConvention,
  },
});
