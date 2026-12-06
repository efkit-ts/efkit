import { isAbsolute, relative, sep } from "node:path";

function contains(parent, child) {
  const path = relative(parent, child);
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

export function pathsOverlap(first, second) {
  return contains(first, second) || contains(second, first);
}
