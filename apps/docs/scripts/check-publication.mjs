import { fileURLToPath } from "node:url";
import { versions } from "../src/versions.mjs";
import { validatePromotion } from "./validate-promotion.mjs";
import { validateSnapshots } from "./validate-snapshots.mjs";

const slug = process.argv[2];
if (!slug || process.argv.length !== 3) {
  throw new Error("Provide exactly one pending snapshot slug");
}
const root = fileURLToPath(new URL("../../..", import.meta.url));
validateSnapshots(versions, root);
await validatePromotion(versions, slug, root);
console.log(`Registry packages match the verified artifacts for ${slug}.`);
