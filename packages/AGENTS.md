# Package source guidelines

Applies to packages. Inherit [repository guidelines](../AGENTS.md); each package's
AGENTS.md adds ownership and implementation constraints.

## Layout and exports

- Organize `src/` by code kind: `services/`, `decorators/`, `types/`, `lib/` and
  other appropriate kind folders, not Clean Architecture layers.
- Package filenames do not repeat their folder's role:
  `services/application-runtime.ts` and `decorators/use-layer.ts`.
- A suffix may remain when part of the exported class name, such as
  `provider.module.ts` exporting `ProviderModule`.
- Keep public entrypoint barrels at the source root. Preserve exported names
  instead of changing APIs to satisfy a filename label.
- A barrel exports what an application, adapter or sibling package imports, the
  types those exports name and the option types of its public APIs. A helper
  only its own package calls stays unexported.
- `types/` contains type declarations and service interfaces, with type-only
  imports and re-exports.
- Place contracts, when present, in `contracts/dtos/`, `contracts/consts/` and
  `contracts/abstracts/`; additional categories are allowed. Package contract
  filenames need no category suffix.
- Contracts contain non-executable declarations. DTOs are type-only; consts
  contain constants/enums; abstract contracts must not contain concrete methods.
- `lib/` is general-purpose code. It must not depend on Efkit or
  application-specific/local runtime implementation outside lib.
- One value export per implementation file; type/interface exports do not count.
  Pure explicit barrels are allowed. Compiler fixtures use their configured
  export-rule exemption, not a new package-wide exclusion.

## Manifests

- Declare `effect`, the Efkit packages a package plugs into, and third-party
  libraries whose instances or types users pass in as `peerDependencies`. Use
  caret or `workspace:^` ranges and repeat each peer as an exact
  `devDependencies` pin.
- Mark a peer optional only when no entry imports it unless the user opts into
  that feature (a subpath or a lazily loaded `import()`).
- Keep stateless internal layers and engines users never touch in
  `dependencies`.
- Tests import only declared packages. Do not add a test-only edge that forms a
  workspace cycle; move the test to the package that already depends on both.

## Profiles

- Portable runtime libraries use `@efkit/config/ts-config.module.json`, without
  ambient Node globals. Compiler/linter tooling uses the separate tooling profile.
- Package builds extend a shared profile directly, never the workspace root
  config. The root config supplies source aliases and workspace validation only.
- Shared profiles must not hard-code workspace paths, rootDir or outDir.
- Static configuration assets may remain at package roots and require no build.
