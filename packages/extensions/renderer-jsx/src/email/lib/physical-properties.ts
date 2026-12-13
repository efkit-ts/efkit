const logical = /^(padding|margin|inset)-(inline|block)(-start|-end)?$/;

/** The physical box properties of a logical one in a left-to-right document, or undefined. */
export function physicalProperties(property: string): string[] | undefined {
  const match = logical.exec(property);
  if (!match) {
    return undefined;
  }
  const [, kind, axis, edge = ""] = match;
  const [start, end] = axis === "inline" ? ["left", "right"] : ["top", "bottom"];
  const sides = edge === "-start" ? [start] : edge === "-end" ? [end] : [start, end];
  return sides.map((side) => `${kind}-${side}`);
}
