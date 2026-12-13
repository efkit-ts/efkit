function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function capture(
  pattern: string,
  name: string,
  names: Set<string>,
  values?: Readonly<Record<string, string>>,
): string {
  if (values) {
    const value = values[name];
    if (!Object.hasOwn(values, name) || value === undefined) {
      throw new Error(`Unknown architecture capture {${name}} in ${pattern}`);
    }
    return escape(value);
  }
  if (names.has(name)) {
    throw new Error(`Duplicate architecture capture {${name}} in ${pattern}`);
  }
  names.add(name);
  return `(?<${name}>[^/]+)`;
}

export function compilePattern(pattern: string, values?: Readonly<Record<string, string>>) {
  let regex = "^";
  const names = new Set<string>();
  let index = 0;
  while (index < pattern.length) {
    const char = pattern.charAt(index);
    if (char === "{") {
      const end = pattern.indexOf("}", index);
      const name = pattern.slice(index + 1, end);
      if (end < 0 || !/^[a-zA-Z]\w*$/.test(name)) {
        throw new Error(`Invalid architecture capture in ${pattern}`);
      }
      regex += capture(pattern, name, names, values);
      index = end;
    } else if (char === "*" && pattern[index + 1] === "*") {
      if (pattern[index + 2] === "/") {
        regex += "(?:.*/)?";
        index += 2;
      } else {
        regex += ".*";
        index++;
      }
    } else if (char === "*") {
      regex += "[^/]*";
    } else if (char === "?") {
      regex += "[^/]";
    } else {
      regex += escape(char);
    }
    index++;
  }
  const compiled = new RegExp(`${regex}$`);
  return {
    names,
    match(path: string): Record<string, string> | undefined {
      const match = compiled.exec(path);
      return match ? { ...match.groups } : undefined;
    },
  };
}
