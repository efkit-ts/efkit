#!/usr/bin/env node
import { relative } from "node:path";
import { resolveConfig } from "vite";
import type { RouteTypesResult } from "../plugins/efkit-route-types.js";

/**
 * `efkit-routes`: writes the file that registers the application's routes with the router, with
 * the options of its `vite.config.ts`, without starting the dev server. `--check` writes nothing
 * and exits with 1 when the file is not what the pages declare, for CI and hooks.
 */
const check = process.argv.includes("--check");
const config = await resolveConfig({}, "build");
const plugin = config.plugins.find((candidate) => candidate.name === "efkit:route-types") as
  | { api?: { generate(check: boolean): RouteTypesResult | undefined } }
  | undefined;
if (!plugin?.api) {
  console.error("efkit-routes: vite.config.ts does not use efkit() from @efkit/vite");
  process.exit(2);
}
const result = plugin.api.generate(check);
if (!result) {
  console.log("efkit-routes: routeTypes is off or the root module is missing; nothing to write");
} else {
  const file = relative(process.cwd(), result.file);
  if (check && result.changed) {
    console.error(`efkit-routes: ${file} is out of date; run efkit-routes`);
    process.exit(1);
  }
  console.log(`efkit-routes: ${file} ${result.changed ? "written" : "is up to date"}`);
}
