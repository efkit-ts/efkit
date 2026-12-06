export function requireReleaseReadiness(snapshots) {
  if (snapshots.length > 0) {
    throw new Error(
      "Release snapshots are blocked until release-set filtering and reference provenance are verified.",
    );
  }
}
