/**
 * A deployed sub-path such as `/efkit/` without its trailing slashes, so that `/efkit` and
 * `/efkit/` name the same base; empty when the site is served from the root.
 * @param {string | undefined} path
 * @returns {string}
 */
export function trimBase(path) {
  let end = path?.length ?? 0;
  while (end > 0 && path[end - 1] === "/") {
    end -= 1;
  }
  return path?.slice(0, end) ?? "";
}
