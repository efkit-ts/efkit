import type { OxlintConfig } from "oxlint";

declare const config: OxlintConfig & {
  readonly rules: NonNullable<OxlintConfig["rules"]>;
};
export default config;
