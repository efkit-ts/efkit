import { validateCheckout } from "./validate-checkout.mjs";
import { verifyPublication } from "./verify-publication.mjs";

export async function validatePromotion(snapshots, slug, root, fetchImpl = fetch) {
  const snapshot = snapshots.find((candidate) => candidate.slug === slug);
  if (!snapshot || snapshot.status !== "pending") {
    throw new Error(`Pending snapshot not found: ${slug}`);
  }
  validateCheckout(root, snapshot.sourceTag);
  await verifyPublication(snapshot.packages, fetchImpl);
  return snapshot;
}
