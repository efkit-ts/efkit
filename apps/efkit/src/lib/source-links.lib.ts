interface Listing {
  list(path: string): Promise<readonly string[]>;
}

interface Joining {
  join(...paths: readonly string[]): string;
}

/**
 * Resolves each package name to the `link:` target of `@efkit/<name>` in a source checkout,
 * where packages live under `packages/<group>/<name>`.
 */
export async function sourceLinks(
  files: Listing,
  paths: Joining,
  source: string,
): Promise<(name: string) => string> {
  const packages = paths.join(source, "packages");
  const links: Record<string, string> = {};
  for (const group of await files.list(packages)) {
    // Entries of `packages/` that are not folders, such as AGENTS.md, hold no package.
    for (const entry of await files.list(paths.join(packages, group)).catch(() => [])) {
      links[entry] = `link:${paths.join(packages, group, entry)}`;
    }
  }
  return (name) => {
    const link = links[name];
    if (!link) {
      throw new Error(`Package @efkit/${name} is not in ${packages}`);
    }
    return link;
  };
}
