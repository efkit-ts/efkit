export function moduleName(value: string) {
  const stripped = value.replace(/\.module$/i, "").replace(/Module$/, "");
  const kebab = stripped
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[_\s]+/g, "-")
    .toLowerCase();
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(kebab)) {
    throw new Error(`Invalid module name "${value}"`);
  }
  return {
    kebab,
    pascal: kebab
      .split("-")
      .map((word) => word[0]!.toUpperCase() + word.slice(1))
      .join(""),
  };
}
