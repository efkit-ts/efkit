declare module "*.tsrx";

declare module "virtual:efkit/assets" {
  export const head: string;
  export const files: { readonly root: string; readonly prefix: string } | undefined;
}
