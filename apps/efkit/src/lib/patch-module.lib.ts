function insertImports(source: string, imports: string) {
  const requested = imports.split("\n").filter((line) => line.trim());
  const added: string[] = [];
  for (const line of requested) {
    if (source.split("\n").includes(line)) {
      continue;
    }
    const incoming = line.match(/^import (type )?\{([^}]+)\} from "([^"]+)";$/);
    if (!incoming) {
      added.push(line);
      continue;
    }
    const existing = [...source.matchAll(/^import (type )?\{([^}]+)\} from "([^"]+)";$/gm)].filter(
      (match) => match[1] === incoming[1] && match[3] === incoming[3],
    );
    if (!existing.length) {
      added.push(line);
      continue;
    }
    const names = new Set(
      [...existing.flatMap((match) => match[2]!.split(",")), ...incoming[2]!.split(",")]
        .map((name) => name.trim())
        .filter(Boolean),
    );
    for (let index = existing.length - 1; index >= 0; index--) {
      const match = existing[index]!;
      const start = match.index!;
      const replacement =
        index === 0
          ? `import ${incoming[1] ?? ""}{ ${[...names].join(", ")} } from "${incoming[3]}";`
          : "";
      source = `${source.slice(0, start)}${replacement}${source.slice(start + match[0].length)}`;
    }
  }
  if (added.length === 0) {
    return source;
  }
  const matches = [...source.matchAll(/^import\s[\s\S]*?;\s*$/gm)];
  const last = matches.at(-1);
  if (!last || last.index === undefined) {
    throw new Error('anchor "import " not found');
  }
  const at = last.index + last[0].length;
  return `${source.slice(0, at)}\n${added.join("\n")}${source.slice(at)}`;
}

/** The module decorator, with or without options: the anchor of declarations and composition. */
const moduleDecorator = /^@Module(?:\(\)|\(([\s\S]*?)\))[ \t]*$/m;

export function patchModule(
  source: string,
  imports: string,
  declarations: string,
  decorators: string,
  composition: boolean,
) {
  let next = insertImports(source, imports);
  if (declarations.trim() && !next.includes(declarations.trim())) {
    const anchor = moduleDecorator.exec(next)?.index ?? -1;
    if (anchor < 0) {
      throw new Error('anchor "@Module()" not found');
    }
    next = `${next.slice(0, anchor)}${declarations.trim()}\n\n${next.slice(anchor)}`;
  }
  const fresh = decorators.trim();
  if (!fresh || next.includes(fresh)) {
    return next;
  }
  if (composition) {
    const uses = [...next.matchAll(/^@UseModule\(.*\)\s*$/gm)];
    const last = uses.at(-1);
    const module = moduleDecorator.exec(next);
    const anchor = last
      ? last.index! + last[0].length
      : (module?.index ?? -1) + (module?.[0].length ?? 0);
    if (anchor < "@Module()".length) {
      throw new Error('anchor "@Module()" not found');
    }
    return `${next.slice(0, anchor)}\n${fresh}${next.slice(anchor)}`;
  }
  const anchor = next.search(/^(?:export )?class \w+Module\b/m);
  if (anchor < 0) {
    throw new Error('anchor "class <Name>Module" not found');
  }
  return `${next.slice(0, anchor)}${fresh}\n${next.slice(anchor)}`;
}
