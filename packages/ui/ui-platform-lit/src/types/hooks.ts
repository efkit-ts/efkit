import type { Environment } from "@efkit/ui-platform";
import type { RouterHost } from "./router-host.js";

/** One effect recorded by a component's hook state. */
export interface EffectSlot {
  readonly kind: "effect";
  deps: readonly unknown[] | undefined;
  initialized: boolean;
  pending: (() => void | (() => void)) | undefined;
  cleanup: (() => void) | undefined;
}

/** One state cell recorded by a component's hook state. */
export interface StateSlot {
  readonly kind: "state";
  value: unknown;
  setter: ((next: unknown) => void) | undefined;
}

/** One ref recorded by a component's hook state. */
export interface RefSlot<T = unknown> {
  readonly kind: "ref";
  current: T;
}

export type HookSlot = EffectSlot | StateSlot | RefSlot;

/** The per-component hook state and render scheduler a Lit render uses. */
export interface HookHost {
  readonly key: string;
  component?: unknown;
  environment: Environment | undefined;
  routerHost: RouterHost | undefined;
  readonly hooks: HookSlot[];
  cursor: number;
  readonly pending: EffectSlot[];
  server: boolean;
  visited: boolean;
  schedule(): void;
}
