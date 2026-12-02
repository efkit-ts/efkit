function normalize(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/module$/, "");
}

export function matchModule<T extends { readonly name: string }>(
  modules: readonly T[],
  input: string,
): T {
  const matches = modules.filter((module) => normalize(module.name) === normalize(input));
  if (matches.length !== 1) {
    const available = modules.map((module) => module.name).join(", ");
    throw new Error(
      matches.length === 0
        ? `Unknown module "${input}"; available: ${available}`
        : `Ambiguous module "${input}"; matches: ${matches.map((module) => module.name).join(", ")}`,
    );
  }
  return matches[0]!;
}
