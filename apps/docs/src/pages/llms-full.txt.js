// The plugin's own `llms-full.txt` route includes every page, and the generated API reference is
// thousands of them; this route takes the plugin's generator and leaves that reference out.
import { generateLlmsTxt } from "../../node_modules/starlight-llms-txt/generator.ts"; // NOSONAR: the plugin does not export its generator
import { versions } from "../versions.mjs";

export const prerender = true;

/** @type {import("astro").APIRoute} */
export const GET = async (context) =>
  new Response(
    await generateLlmsTxt(context, {
      minify: false,
      description:
        "This is the full developer documentation for Efkit, without the generated API reference",
      exclude: ["api/**", ...versions.map(({ slug }) => `${slug}/**`)],
    }),
  );
