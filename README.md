<p align="center">
  <a href="https://efkit-ts.github.io/efkit/">
    <img src="./apps/docs/public/social-preview.png" alt="Efkit: a TypeScript application toolkit built on Effect" width="640" />
  </a>
</p>

[![npm](https://img.shields.io/npm/v/@efkit/core)](https://www.npmjs.com/package/@efkit/core)
[![Documentation](https://img.shields.io/badge/documentation-efkit--ts.github.io%2Fefkit-2563eb?logo=astro&logoColor=white)](https://efkit-ts.github.io/efkit/)
[![CI](https://github.com/efkit-ts/efkit/actions/workflows/ci.yml/badge.svg)](https://github.com/efkit-ts/efkit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Efkit is a TypeScript application toolkit built on Effect. Compose modules,
decorators and ordinary services into applications with scoped dependencies
and lifecycles.

[Documentation](https://efkit-ts.github.io/efkit/) ·
[Report an issue](https://github.com/efkit-ts/efkit/issues/new) ·
[Contributing](./CONTRIBUTING.md)

## What you can build

- Organize applications with modules, dependency injection and scoped resources.
- Add HTTP, RPC, messaging, background tasks and other capabilities as needed.
- Use ordinary TypeScript services alongside Effect when it helps.

## Get started

Use Node.js 24.11 or later in the 24.x line, or Node.js 26 or later.
The examples use pnpm 12.23.0.

Create a project and choose Node and pnpm at the prompts:

```sh
pnpm dlx --package=@efkit/create@latest create my-app
cd my-app
pnpm install
pnpm build
pnpm start
```

The starter provides an application module; add the capabilities your
application needs. Continue with the first application and HTTP tutorials in
the [documentation](https://efkit-ts.github.io/efkit/).

## Efkit CLI

The generated project includes the Efkit CLI:

```sh
pnpm exec efkit --help
pnpm exec efkit module:add --name user --capability plain --database none
pnpm exec efkit feature:add --module user --feature http
```

The CLI can also scaffold adapters and generate client types from schemas.
See the CLI guide in the [documentation](https://efkit-ts.github.io/efkit/)
for commands and options.

## Documentation

Visit the [documentation](https://efkit-ts.github.io/efkit/) for tutorials,
capabilities, examples and the API reference.
For contributors, the [documentation index](./docs/README.md) links to the
architecture, package map and development guides.

## Contributing

Issues and pull requests are welcome. Read the
[contributing guide](./CONTRIBUTING.md) for reporting issues, opening pull
requests and setting up the workspace. Pull requests normally target `next`.

## Contributors

Efkit is built by its contributors.

<!-- contributors:start -->

<a href="https://github.com/joeynq" rel="noopener" title="Joey (@joeynq)"><img src="https://avatars.githubusercontent.com/u/2326129?v=4&s=64" alt="" width="48" height="48" /></a>
<!-- contributors:end -->

## License

Efkit is released under the [MIT License](./LICENSE). By contributing, you agree
that your contributions are licensed under the same license.
