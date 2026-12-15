/**
 * The runtime's own building blocks, which its compiler emits for `{value}`: a client route
 * composes them into a reactive children slot.
 */
declare module "ripple/internal/client" {
  export const UNINITIALIZED: unique symbol;
  export function render(fn: () => void, state?: object | null, flags?: number): unknown;
  export function branch(fn: () => void, flags?: number, state?: object | null): object;
  export function destroy_block(block: object, removeDom?: boolean): void;
  export function render_tsrx_element(value: unknown, anchor: ChildNode, block?: unknown): void;
  export interface Tracked<T> {
    get value(): T;
    set value(next: T);
  }
  export function tracked<T>(value: T, block?: unknown): Tracked<T>;
}
