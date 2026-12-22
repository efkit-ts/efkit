export default {
  "*.{js,cjs,mjs,jsx,ts,tsx,mts,cts,vue,svelte,astro}": [
    () => "pnpm --filter @efkit/oxlint-plugin build",
    "effect-tsgo --tsrs-lint oxlint --type-aware --fix --no-error-on-unmatched-pattern",
  ],
  "*.tsrx": [
    "oxc-tsrx-lint --config oxlint.tsrx.json --fix",
    "oxc-tsrx-fmt --config oxfmt.tsrx.json --write",
  ],
  "*.{js,cjs,mjs,jsx,ts,tsx,mts,cts,vue,json,jsonc,json5,yaml,yml,toml,html,css,scss,less,md,mdx,graphql,hbs}":
    "oxfmt --no-error-on-unmatched-pattern",
};
