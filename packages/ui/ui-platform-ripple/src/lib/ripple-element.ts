/** Ripple marks an element with this symbol; both runtimes call its `render`. */
const RIPPLE_ELEMENT = Symbol.for("ripple.element");

/**
 * The children a layout renders. The server runtime calls `render(props)`, the client runtime
 * `render(anchor, block, props)`, so one element composes a layout chain on both sides.
 */
export function rippleElement(render: (props: Record<string, unknown>) => unknown) {
  return {
    [RIPPLE_ELEMENT]: true as const,
    render(...args: unknown[]) {
      return render((args.length > 1 ? args[2] : args[0]) as Record<string, unknown>);
    },
  };
}
