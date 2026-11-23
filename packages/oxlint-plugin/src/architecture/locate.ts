import type { Layer, Layout, Location } from "../types/architecture.js";
import { architecture } from "../contracts/consts/architecture.js";

function findLayer(
  parts: string[],
  name: string | undefined,
  module: string | undefined,
  moduleKind: Location["moduleKind"],
): Layer | undefined {
  if (parts.length > (module ? 3 : 1) && name && Object.hasOwn(architecture, name)) {
    return name as Layer;
  }
  if (moduleKind === "infrastructure" && parts.length === 3 && name !== "index.ts") {
    return "infrastructure";
  }
}

export function locate(path: string, layout: Layout): Location | undefined {
  const normalized = path.replaceAll("\\", "/");
  const index = normalized.indexOf("/src/");
  if (index < 0) {
    return;
  }
  const root = normalized.slice(0, index);
  const relative = normalized.slice(index + 5);
  const parts = relative.split("/");
  let name = parts[0];
  let module: string | undefined;
  let moduleKind: Location["moduleKind"];
  if (layout === "app" && name === "modules" && parts.length >= 2 && parts[1]) {
    module = parts[1];
    moduleKind = "feature";
    name = parts[2];
  } else if (layout === "app" && name === "infrastructure" && parts.length >= 3 && parts[1]) {
    module = parts[1];
    moduleKind = "infrastructure";
    name = parts[2];
  }
  const layer = findLayer(parts, name, module, moduleKind);
  const shared =
    layout === "app" && !module && (name === "contracts" || name === "config") && parts.length > 1
      ? name
      : undefined;
  return {
    root,
    path: relative,
    ...(layer ? { layer } : {}),
    ...(module ? { module } : {}),
    ...(moduleKind ? { moduleKind } : {}),
    ...(shared ? { shared } : {}),
  };
}
