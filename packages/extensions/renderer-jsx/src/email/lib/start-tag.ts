interface Attribute {
  readonly name: string;
  readonly start: number;
  readonly end: number;
  readonly value: number;
  readonly valueEnd: number;
  readonly quote: string;
}

const isSpace = (char: string) => /\s/.test(char);

/** The start tag at `start` carrying `style`, and the index just after that tag in `source`. */
export function startTagWithStyle(
  source: string,
  start: number,
  style: string,
): { readonly text: string; readonly end: number } {
  const tag = source.slice(start);
  const escaped = style.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const attribute = `style="${escaped}"`;
  let index = 1;
  while (index < tag.length && !/[\s>/]/.test(tag.charAt(index))) {
    index++;
  }
  let found: Attribute | undefined;
  while (index < tag.length && tag.charAt(index) !== ">") {
    if (/[\s/]/.test(tag.charAt(index))) {
      index++;
      continue;
    }
    const read = readAttribute(tag, index);
    if (read.name.toLowerCase() === "style") {
      found = read;
    }
    index = read.end;
  }
  const head = tag.slice(0, index + 1);
  const end = start + index + 1;
  if (found?.quote === '"') {
    return {
      text: head.slice(0, found.value) + escaped + head.slice(found.valueEnd),
      end,
    };
  }
  if (found) {
    return { text: head.slice(0, found.start) + attribute + head.slice(found.end), end };
  }
  const close = tag.charAt(index - 1) === "/" ? index - 1 : index;
  const space = isSpace(tag.charAt(close - 1)) ? "" : " ";
  return { text: `${head.slice(0, close)}${space}${attribute}${head.slice(close)}`, end };
}

function readAttribute(tag: string, start: number): Attribute {
  let index = start;
  while (index < tag.length && !/[\s=/>]/.test(tag.charAt(index))) {
    index++;
  }
  const name = tag.slice(start, index);
  while (isSpace(tag.charAt(index))) {
    index++;
  }
  let value = -1;
  let valueEnd = -1;
  let quote = "";
  if (tag.charAt(index) === "=") {
    index++;
    while (isSpace(tag.charAt(index))) {
      index++;
    }
    quote = tag.charAt(index);
    if (quote === '"' || quote === "'") {
      value = ++index;
      while (index < tag.length && tag.charAt(index) !== quote) {
        index++;
      }
      valueEnd = index;
      index++;
    } else {
      quote = "";
      value = index;
      while (index < tag.length && !/[\s>]/.test(tag.charAt(index))) {
        index++;
      }
      valueEnd = index;
    }
  }
  return { name, start, end: index, value, valueEnd, quote };
}
