import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FrameworkId, FrameworkSpec, RouteWorkload } from "./types.js";

const appRoot = fileURLToPath(new URL("../..", import.meta.url));
const bin = join(appRoot, "node_modules", ".bin");
const frameworkDir = (id: FrameworkId) => join(appRoot, "frameworks", id);
const node = process.execPath;
const noColor = { NO_COLOR: "1" };

const frameworks: readonly FrameworkSpec[] = [
  {
    id: "efkit-ripple",
    label: "Efkit UI (Ripple)",
    version: "workspace",
    dir: frameworkDir("efkit-ripple"),
    readyPath: "/",
    build: { command: join(bin, "vite"), args: ["build"], env: noColor },
    start: (port) => ({
      command: node,
      args: ["dist/server/main.js"],
      env: { ...noColor, PORT: String(port) },
    }),
  },
  {
    id: "efkit-react",
    label: "Efkit UI (React)",
    version: "workspace",
    dir: frameworkDir("efkit-react"),
    readyPath: "/",
    build: { command: join(bin, "vite"), args: ["build"], env: noColor },
    start: (port) => ({
      command: node,
      args: ["dist/server/main.js"],
      env: { ...noColor, PORT: String(port) },
    }),
  },
  {
    id: "efkit-lit",
    label: "Efkit UI (Lit)",
    version: "workspace",
    dir: frameworkDir("efkit-lit"),
    readyPath: "/",
    build: { command: join(bin, "vite"), args: ["build"], env: noColor },
    start: (port) => ({
      command: node,
      args: ["dist/server/main.js"],
      env: { ...noColor, PORT: String(port) },
    }),
  },
  {
    id: "next",
    label: "Next.js",
    version: "16.5.3",
    dir: frameworkDir("next"),
    readyPath: "/",
    build: {
      command: join(bin, "next"),
      args: ["build"],
      env: { ...noColor, NEXT_TELEMETRY_DISABLED: "1" },
    },
    start: (port) => ({
      command: join(bin, "next"),
      args: ["start", "-H", "127.0.0.1", "-p", String(port)],
      env: { ...noColor, NEXT_TELEMETRY_DISABLED: "1", PORT: String(port) },
    }),
    notes:
      "App Router; all benchmark routes force dynamic rendering; Server Actions and Suspense streaming.",
  },
  {
    id: "react-router",
    label: "React Router",
    version: "8.5.5",
    dir: frameworkDir("react-router"),
    readyPath: "/",
    build: { command: join(bin, "react-router"), args: ["build"], env: noColor },
    start: (port) => ({
      command: join(bin, "react-router-serve"),
      args: ["build/server/index.js"],
      env: { ...noColor, PORT: String(port) },
    }),
    notes: "Framework mode SSR; route loaders/actions and deferred Await streaming.",
  },
  {
    id: "waku",
    label: "Waku",
    version: "1.0.0-rc.8",
    dir: frameworkDir("waku"),
    readyPath: "/",
    build: { command: join(bin, "waku"), args: ["build"], env: noColor },
    start: (port) => ({
      command: join(bin, "waku"),
      args: ["start"],
      env: { ...noColor, PORT: String(port) },
    }),
    notes: "React Server Components; server functions and Suspense streaming.",
  },
  {
    id: "tanstack-start",
    label: "TanStack Start",
    version: "1.170.3",
    dir: frameworkDir("tanstack-start"),
    readyPath: "/",
    build: { command: join(bin, "vite"), args: ["build"], env: noColor },
    start: (port) => ({
      command: join(bin, "vite"),
      args: ["preview", "--host", "127.0.0.1", "--port", String(port)],
      env: { ...noColor, PORT: String(port) },
    }),
    notes: "TanStack Router + Start server functions and deferred Await streaming.",
  },
  {
    id: "vike",
    label: "Vike",
    version: "0.5.1",
    dir: frameworkDir("vike"),
    readyPath: "/",
    build: { command: join(bin, "vike"), args: ["build"], env: noColor },
    start: (port) => ({
      command: node,
      args: ["dist/server/index.mjs"],
      env: { ...noColor, PORT: String(port) },
    }),
    notes: "vike-react with Hono server integration; +data streaming and API-route server action.",
  },
];

export const frameworkById = (id: FrameworkId): FrameworkSpec => {
  const found = frameworks.find((framework) => framework.id === id);
  if (!found) {
    throw new Error(`Unknown framework: ${id}`);
  }
  return found;
};

export const workloads: readonly RouteWorkload[] = [
  { id: "home", label: "Home (layout + page data)", path: "/" },
  { id: "users", label: "Users (nested layout + query filter)", path: "/users?filter=London" },
  { id: "detail", label: "User detail (dynamic param)", path: "/users/2" },
  { id: "stream", label: "Stream (shell + 100ms late region)", path: "/stream" },
];

export const allFrameworkIds: readonly FrameworkId[] = frameworks.map(({ id }) => id);
