import { fileURLToPath } from "node:url";
import { versions } from "../src/versions.mjs";
import { validateCheckout } from "./validate-checkout.mjs";
import { validateSnapshots } from "./validate-snapshots.mjs";
import { verifyPackedPackages } from "./verify-packed-packages.mjs";

const [slug, directory] = process.argv.slice(2);
if (!slug || !directory || process.argv.length !== 4) {
  throw new Error("Provide a pending snapshot slug and a packed-artifact directory");
}
const root = fileURLToPath(new URL("../../..", import.meta.url));
validateSnapshots(versions, root);
const snapshot = versions.find((candidate) => candidate.slug === slug);
if (!snapshot || snapshot.status !== "pending") {
  throw new Error(`Pending snapshot not found: ${slug}`);
}
validateCheckout(root, snapshot.sourceTag);
await verifyPackedPackages(snapshot.packages, directory, root);
console.log(`Packed artifacts match the pending snapshot ${slug}.`);
