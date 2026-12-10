import { listReleases } from "./github-releases.mjs";
import { nextSlug } from "./next-slug.mjs";

// Prints the slug the next-branch documentation publishes under. The Docs workflow uses it for
// the branch build's EFKIT_DOCS_BASE: `v<major>-alpha` of the newest alpha release, or `next`
// when no alpha release exists.
const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token } = process.env;
if (!repository || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || !token) {
  throw new Error("GITHUB_REPOSITORY and GITHUB_TOKEN are required");
}
const releases = await listReleases(repository, token);
process.stdout.write(nextSlug(releases));
