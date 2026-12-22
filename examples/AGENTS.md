# Example application guidelines

Inherit [repository guidelines](../AGENTS.md). These application conventions are
stricter than the suffix-free library conventions in packages.

## Layout and naming

- Use `src/app.ts` as the composition root.
- Use `src/main.ts` for the primary entrypoint. A separate `src/cli.ts` may
  consume the same composition root for commands that do not start the server.
  A UI application's custom browser entry is `src/client.ts`.
- Feature modules live in `src/modules/<name>/`. Keep module composition at the
  module root; use `domain/`, `application/`, `infrastructure/` and `presentation/`
  with code-kind folders inside each layer.
- A UI application (`examples/example-ui-ripple`, `examples/example-ui-react`) uses
  `src/modules/<name>/<kind>/`, one folder per kind and no layers, checked by `uiArchitecture`;
  the renderer's kinds may use the others.
- Unused layers may be absent, but implementations cannot live outside configured
  locations. Module-local contracts and lib are neutral shared folders.
- Keep `.service.ts`, `.dto.ts`, `.abstract.ts` and other configured code-kind
  suffixes. Other app contract categories use their folder name as suffix.
- Shared contracts use `src/contracts/dtos/`, `abstracts/` and `consts/`.
  Only enums in consts require `.enum.ts`. Service interfaces belong in `types/`.
- Contracts are non-executable; DTOs/interfaces and their imports are type-only.
- Lib must not import Efkit or non-library local implementation code.

## Dependency direction

- Feature modules cannot import one another.
- Domain has no external dependencies. Application cannot import Efkit or Effect.
- Application depends inward on domain; infrastructure and presentation depend
  inward, not on one another.
- Share declarations through `src/contracts/` and configuration through
  `src/config/`, subject to the configured layer policy.
- Shared infrastructure lives in `src/infrastructure/<name>/`, using code-kind
  folders without inner Clean Architecture direction.
- Shared infrastructure modules may use one another but cannot import features.
  Only feature composition, infrastructure and the host files (`app.ts`,
  `main.ts`, `cli.ts`, and a UI application's `client.ts`) may import shared infrastructure.
- Global middleware uses shared contracts, not private feature imports.

## Hosting

- Process arguments, logging, exit codes and transport belong in the host.
- Use `@UseModule` for composition and providers/events for capability wiring.
- The CLI should finish its work and shut down; do not add a default server.
