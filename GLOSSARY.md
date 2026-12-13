# Efkit

Efkit is a TypeScript application toolkit. Developers write modules, decorators and ordinary TypeScript services, and Efkit turns those declarations into scoped Effect execution. This glossary holds the words the repository uses for its own domain and for the way it documents itself.

## Language

### Documentation

**Agent document**:
A document an agent reads to change this repository correctly: **rules**, **guides**, where to look, and the design **reference**.
_Avoid_: agents document, agent doc

**User document**:
A document for people who use Efkit in their own applications: what it is, how to install it, and its API behavior. The root README and the package READMEs are user documents.
_Avoid_: user doc, public docs

**Development document**:
A document that describes how Efkit is built and shipped: **procedures**, **roadmap items**, **specs** and **decision logs**.
_Avoid_: dev doc, dev document

**Guide**:
How-to material for carrying out one kind of task in this repository.
_Avoid_: how-to, tutorial

**Reference**:
Material consulted on demand for a fact: the design, the package map, the lifecycle stage tables.
_Avoid_: manual

**Procedure**:
The ordered steps to one outcome in developing Efkit, such as setting up or releasing.
_Avoid_: process, runbook

**Rule**:
A constraint on a change to this repository that an agent must never break.
_Avoid_: policy, requirement

**Roadmap item**:
Proposed work listed in the roadmap until it ships; removed when it ships.

**Spec**:
The proposal for one feature, published on the issue tracker and closed when the feature lands.
_Avoid_: feature plan, design doc

**Decision log**:
A record of decisions already made and the reasons for them.

**Index**:
The entry document of the repository's documentation: one row per document with its kind, reader and the condition for reaching it.
_Avoid_: table of contents, TOC

### Efkit

**Module**:
A class decorated with `@Module()`. It declares what it adds to an application: imports, providers, handlers and lifecycle hooks.

**Capability**:
A package that adds one kind of work to the application, such as HTTP, messaging or tasks. It owns its metadata category and its interpretation, and builds on the one **event** engine.

**Declaration**:
What a decorator records on a class or method definition at import time. Importing a class does not register it globally.

**Hook**:
A **module** function Efkit calls with `(module, app)`. Init and start hooks declare and run what the module adds; lifecycle hooks manage resources, never application tasks.

**Plan**:
A reusable description of work, computed before the work runs: a **module**'s plan handed from init to start, a provider plan, a bus plan or a dispatch plan.

**Event**:
One execution the application admits, whatever brought it in: an HTTP request, a gRPC call, a CLI command, a WebSocket frame, a broker record or a task run. On the wire, a messaging or WebSocket event is a CloudEvents 1.0 envelope whose `type` is `<prefix>.<namespace>.<event>`, such as `com.acme.messaging.order_created`; the prefix `com.<app.name>` is the application's concern and handlers declare only `<namespace>:<event>`.

**Lifecycle**:
The named stages one **event** runs through: `before` stages, `handle`, then `after` stages. Each **capability** declares its lifecycle.

**Stage**:
A named point of a **lifecycle**, such as `guard` or `validate`, that **middleware** selects with `@OnStage`.

**Middleware**:
A `@Middleware()` class whose `@OnStage` methods hook a **lifecycle**'s **stages**. It is the one mechanism for cross-cutting behavior.

**Error handler**:
A handler registered in a **module**'s `errorHandlers`. A failure tries the failing module's handlers, then the root module's; an unmarked handler is the catch-all.

**Service key**:
The call a class service uses to read one of its dependencies: `yield* serviceKey(Token)`.

**Adapter**:
A class that implements the **capability** interfaces a transport supports over one shared connection, resolved through a token.

**Module shorthand**:
A **module** decorator for one **capability**, such as `UseHttp` or `UseEvents`, built with `createDecorator` and taking `LazyOptions`.

**Application host**:
The part of an application that chooses the transport, composes the **capability** **modules** and owns process exit. The `@efkit/app` package provides it.

**Feature**:
A typed token that `Feature.enable` or `Feature.variant` declares and `UseFeatures` registers on a **module**. A service reads it with `yield* featureKey(...)` for the **branch** the **adapter** selects.

**Branch**:
What a **feature** resolves to: the token of a singleton provider, a generator that reads what it needs, or an Effect. It is built once when the application starts.

**Decision**:
The **adapter**'s evaluation of a **feature** for the **subject** of one DI operation. Every reader in that operation shares the selected **branch**.

**Subject**:
What an **adapter** evaluates a **feature** for: the `id`, `source`, `type`, `subject` and `time` of the **event**, its extension attributes and its `actor`.
