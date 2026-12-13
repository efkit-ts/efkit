/** A feature of the Unleash API: a toggle with its strategies and variants. */
export interface Feature {
  readonly name: string;
  readonly type: "release";
  readonly enabled: boolean;
  readonly strategies: readonly unknown[];
  readonly variants?: readonly { readonly name: string; readonly weight: number }[];
}

/** A feature with `control` and `pilot` variants, where `variant` takes every rollout. */
export const rollout = (name: string, variant: string): Feature => ({
  name,
  type: "release",
  enabled: true,
  strategies: [{ name: "default" }],
  variants: [
    { name: "control", weight: variant === "control" ? 1000 : 0 },
    { name: "pilot", weight: variant === "pilot" ? 1000 : 0 },
  ],
});
