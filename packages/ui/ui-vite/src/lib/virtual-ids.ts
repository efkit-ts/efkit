/** The ids of the modules the plugin generates; they carry no `\0` so Vite serves them by `/@id/`. */
export const virtualIds = {
  client: "virtual:efkit/client",
  assets: "virtual:efkit/assets",
  actions: "virtual:efkit/actions",
} as const;
