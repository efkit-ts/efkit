/** `@efkit/ui-platform-ripple`'s Vite plugin marks a component that reads its props where it uses them. */
const lazyProps = Symbol.for("efkit.lazyProps");

/** Whether a component follows new props in place, rather than needing to start again. */
export function isLazyProps(component: unknown): boolean {
  return (component as Record<symbol, unknown>)[lazyProps] === true;
}
