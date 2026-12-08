# CI/CD redesign

> For maintainers and agents. Kind: roadmap.

The target is automated, synchronized releases and tag-based documentation.
This plan tracks rollout and verification; the current procedure is in
[releasing.md](./releasing.md).

## Target

- `main` releases stable packages to `latest`; `next` releases `alpha`.
- Conventional Commits select the largest bump in each validated push.
  Documentation changes are patches; non-release commits do not publish.
- The package set shares one version. Git tags and release assets identify
  the source, package artifacts, release notes, and documentation snapshot.
- GitHub Pages serves the latest stable snapshot of every retained major and
  the latest alpha. Each deployment includes all retained snapshots.
- Older-major fixes may use a maintenance branch when needed. Such a release
  must not move the global `latest` tag.

## Rollout

1. Configure and test conventional-commit classification, version selection,
   immutable tags, trusted publishing, and retry behavior without publishing.
2. Build documentation from the tagged release and verify its package set and
   reference declarations against the packed artifacts.
3. Assemble retained release snapshots into one GitHub Pages artifact. Verify
   stable and alpha paths, version navigation, integrity checks, and explicit
   removal of an older major.
4. Configure branch protection, npm trusted publishers, and GitHub Pages.
   Rehearse the full Actions path, then enable publication after verification.
5. Add an older-major maintenance release path when one is needed, preserving
   the global `latest` tag and retaining the other documentation versions.

## Verification

Exercise release decisions and failure cases with fixtures, including a
docs-only patch, an alpha, a stable promotion, conflicting registry content,
and a partial-publication retry. Build and install the packed package set in a
clean consumer. Build the documentation from its tag and reject a missing
package or a declaration that differs from the packed artifact.

Before enabling publication, verify the GitHub Actions and npm permissions and
the Pages deployment using an explicitly approved live release. Keep existing
Git tags and npm versions intact throughout the transition.
