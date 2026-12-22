/** A `@Module` decorator with or without options, on one line or several. */
const decorator = /^@Module(?:\(\)|\(([\s\S]*?)\))[ \t]*$/m;

/** The identity an existing decorator's options declare, when they declare one. */
function declaredIdentity(options: string) {
  const namespace = /(?:^|[,{]\s*)namespace:\s*"([^"]*)"/.exec(options)?.[1];
  const name = /(?:^|[,{]\s*)name:\s*"([^"]*)"/.exec(options)?.[1];
  return namespace === undefined && name === undefined
    ? undefined
    : `@${namespace ?? "?"}/${name ?? "?"}`;
}

/**
 * Gives a module the identity that owns its application settings and declares one settings
 * section on it. An existing identity and other decorator options are kept; a different
 * identity is a conflict. A second section extends the settings the module already declares.
 */
export function declareModuleSettings(
  source: string,
  name: { readonly kebab: string; readonly pascal: string },
  section: string,
): string {
  const match = decorator.exec(source);
  if (!match) {
    throw new Error('anchor "@Module()" not found');
  }
  const identity = `namespace: "app", name: "${name.kebab}"`;
  const expected = `@app/${name.kebab}`;
  let next = source;
  if (match[1] === undefined) {
    next = source.replace(match[0], `@Module({ ${identity} })`);
  } else {
    const declared = declaredIdentity(match[1]);
    if (declared !== undefined && declared !== expected) {
      throw new Error(
        `${name.pascal}Module already declares identity "${declared}"; generated settings need "${expected}"`,
      );
    }
    if (declared === undefined) {
      // The identity leads the options; whatever the decorator declared stays after it.
      const body = match[1].trim().slice(1);
      next = source.replace(
        match[0],
        body.includes(":") ? `@Module({ ${identity},${body})` : `@Module({ ${identity} })`,
      );
    }
  }
  const opening = new RegExp(String.raw`^interface ${name.pascal}Settings \{\n`, "m");
  if (opening.test(next)) {
    return next.replace(opening, (line) => `${line}${section}`);
  }
  const claim =
    `/** The application settings ${name.pascal}Module owns, passed to \`createApplication\` under \`"${expected}"\`. */\n` +
    `interface ${name.pascal}Settings {\n${section}}\n\n` +
    `declare module "@efkit/core" {\n` +
    `  interface ApplicationModuleSettings {\n` +
    `    readonly "${expected}": ${name.pascal}Settings;\n` +
    `  }\n` +
    `}\n\n`;
  const at = decorator.exec(next)?.index ?? -1;
  if (at < 0) {
    throw new Error('anchor "@Module()" not found');
  }
  return `${next.slice(0, at).trimEnd()}\n\n${claim}${next.slice(at)}`;
}
