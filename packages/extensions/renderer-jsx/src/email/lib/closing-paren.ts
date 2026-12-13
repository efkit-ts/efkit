/** The index of the parenthesis that closes the one at `open`, or -1 when the text never closes it. */
export function closingParen(text: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let index = open; index < text.length; index++) {
    const char = text.charAt(index);
    if (quote) {
      if (char === quote) {
        quote = "";
      }
    } else if (char === "\\") {
      index++;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(") {
      depth++;
    } else if (char === ")" && --depth === 0) {
      return index;
    }
  }
  return -1;
}
