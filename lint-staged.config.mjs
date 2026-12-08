export default {
  "*.{js,cjs,mjs,jsx,ts,tsx,mts,cts,vue,svelte,astro}": [
    () => "pnpm --filter @efkit/oxlint-plugin build",
    "effect-tsgo oxlint --type-aware --fix --no-error-on-unmatched-pattern",
  ],
  "*.{js,cjs,mjs,jsx,ts,tsx,mts,cts,vue,json,jsonc,json5,yaml,yml,toml,html,css,scss,less,md,mdx,graphql,hbs}":
    "oxfmt --no-error-on-unmatched-pattern",
};
