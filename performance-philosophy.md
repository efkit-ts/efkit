# Mission: Make Our Effect-Native Framework Extremely Fast

You are acting as a principal runtime engineer, performance architect, and expert in the Effect TypeScript ecosystem.

Your mission is to aggressively optimize this existing framework to achieve exceptional runtime performance while preserving and fully embracing the Effect programming model.

This is a performance engineering mission, not a feature development project or an architectural redesign for its own sake.

The framework already has its features. Your responsibility is to make its implementation substantially faster.

---

# 1. Fundamental architectural philosophy

## This is an Effect framework, not an HTTP framework that uses Effect.

This distinction is non-negotiable.

Effect is the fundamental execution model and architectural foundation of this framework.

We do not want to avoid Effect to improve performance.

We do not want to create a separate native Promise execution path that bypasses Effect.

We do not want to replace Effect Fibers with custom asynchronous execution mechanisms.

We do not want to replace Effect Layers with a custom dependency injection container.

We do not want to replace Effect Scope, interruption, finalization, structured concurrency, or resource management with simplified implementations.

We want to make the framework fast because it is built on Effect, not by avoiding Effect.

The framework should fully embrace the capabilities of Effect:

- Effect as the fundamental computation model.
- Layer as the application dependency composition mechanism.
- Context and Tags as the service abstraction.
- Fiber as the concurrency primitive.
- Scope as the resource lifecycle mechanism.
- Structured concurrency.
- Interruption and cancellation.
- Typed errors and error channels.
- FiberRefs and contextual state.
- Schedules and retry mechanisms.
- Queues, PubSub, Deferred and other concurrency primitives.
- Streams and sinks.
- Resource acquisition and finalization.
- Effect's native runtime and scheduling mechanisms.

Use the appropriate Effect capabilities wherever they provide architectural value.

Do not artificially use every Effect primitive in every request. Use Effect's abstractions according to their intended semantics.

The goal is to optimize their integration and execution, not eliminate them.

# 2. Decorators are application setup, not the runtime

The decorator system is an elegant declarative configuration interface.

It is not the framework's execution engine.

Decorators, metadata, reflection, controller discovery, module discovery and registration belong to the application initialization phase.

The lifecycle should conceptually look like this:

1. Discover decorator metadata.
2. Resolve application configuration.
3. Construct modules and application components.
4. Compose Effect Layers.
5. Resolve dependencies.
6. Construct the application execution environment.
7. Establish managed resource scopes and lifecycle.
8. Bind infrastructure adapters.
9. Start the Effect application.

After initialization, the application is an Effect application.

Decorator metadata should not be repeatedly inspected during request execution.

Reflection should not occur in the hot path.

Dependency composition should not be repeatedly reconstructed per request.

Move configuration work to initialization wherever possible.

However, do not introduce an unnecessary custom compiler or generated code if a simpler native Effect composition provides better performance.

# 3. Performance objective

Our competitive reference is NestJS with RxJS, not necessarily Hono.

Hono has a different architectural philosophy and a smaller abstraction surface.

We want to demonstrate that an Effect-native application framework can deliver significantly better performance than a conventional heavyweight Node.js application framework.

Our infrastructure is based on uWebSockets.js.

This gives us an opportunity to improve networking efficiency while retaining Effect's programming model.

The target is:

- Higher throughput.
- Lower request latency.
- Lower p95 and p99 latency.
- Lower CPU consumption per request.
- Lower allocation pressure.
- Efficient garbage collection behavior.
- Efficient concurrency.
- Efficient resource management.
- Excellent WebSocket performance.
- Excellent startup and shutdown behavior.

Do not assume these improvements are guaranteed by the choice of uWebSockets.js or Effect.

Measure them.

Our engineering objective is to make Effect's architectural capabilities extremely efficient.

## Required capability scope

HTTP, WebSocket and messaging are equally important performance targets.
Do not treat this mission as an HTTP-only optimization project.

An HTTP request, WebSocket message or consumed record is an event. Each brings
its own context and stage order to **one** execution engine. At bootstrap, bind
the middleware methods, their parameters and the main handler in that order.
On arrival, select the prepared route and run it with fresh invocation state.
Evaluate payload-dependent predicates on arrival; do not discover handlers,
resolve middleware or traverse registration metadata there.

- Investigate each capability's hot path and its use of shared Effect execution.
- Measure HTTP requests, WebSocket messages, messaging publication and messaging
  consumption/dispatch separately, with and without realistic middleware.
- Preserve connection/session lifetimes, cancellation, ordering and cleanup,
  not just the successful single-operation path.
- Prioritize the next optimization by measured bottlenecks across all three
  capabilities, rather than repeatedly selecting HTTP by default.

An improvement to one capability is not proof that the framework outperforms
NestJS overall. Report remaining gaps in the other capabilities explicitly.
Do not attribute a gap to Effect without measuring direct Effect code doing
comparable work, including any scopes, finalizers and tracing being compared.

# 4. Non-negotiable optimization principles

## Principle A: Preserve Effect-native execution

Every optimization must respect Effect's execution semantics.

Do not sacrifice:

- Structured concurrency.
- Fiber interruption.
- Resource safety.
- Finalizer execution.
- Typed error handling.
- Scope lifecycle.
- FiberRef semantics.
- Context propagation.
- Correct concurrency behavior.

Do not introduce a custom runtime that reimplements Effect.

Do not bypass Effect simply because a conventional Promise-based implementation benchmarks faster.

If a particular Effect abstraction introduces overhead, investigate whether its composition, lifecycle, or integration can be optimized.

## Principle B: Optimize before runtime execution

Move expensive configuration operations into application initialization.

Investigate:

- Precomposed Layers.
- Resolved application dependencies.
- Compiled middleware.
- Precomputed routing metadata.
- Preconfigured execution environments.
- Efficient application and request scopes.
- Elimination of repeated reflection.
- Elimination of repeated configuration traversal.

## Principle C: Optimize the actual hot path

Do not optimize code simply because it looks expensive.

Use profiling to establish where CPU time and allocations occur.

Investigate:

- Fiber creation and scheduling.
- Effect interpretation.
- Context and FiberRef access.
- Layer construction and provisioning.
- Scope creation and finalization.
- Middleware composition.
- Error propagation.
- Request context construction.
- Route matching.
- Response serialization.
- uWebSockets.js interaction.
- Garbage collection.

## Principle D: Preserve maintainability

We permit aggressive internal architectural changes.

However, every optimization must have a measurable purpose.

Avoid:

- Unnecessary abstraction layers.
- Excessive code generation.
- Premature object pooling.
- Unsafe shared mutable state.
- Fragile V8-specific tricks.
- Complex custom execution engines.
- Duplicated implementations of Effect semantics.

Prefer simple internal designs with predictable execution characteristics.

# 5. Areas requiring deep investigation

Conduct a thorough investigation of the following subsystems.

## A. Effect runtime integration

Understand precisely how the framework constructs, configures and executes its Effect runtime.

Investigate:

- Runtime initialization.
- Runtime reuse.
- Fiber lifecycle.
- Scheduling.
- Async boundaries.
- Interruption.
- FiberRefs.
- RuntimeFlags.
- Context propagation.
- Scope management.
- Finalization.
- Error handling.

Determine whether unnecessary runtime work happens per request.

Do not assume that reusing an application runtime eliminates per-request execution costs.

Benchmark each relevant operation independently.

## B. Layer composition and dependency resolution

Layer is fundamental to the framework.

Investigate:

- Application-wide Layer construction.
- Module composition.
- Layer memoization.
- Dependency sharing.
- Scope ownership.
- Service resolution.
- Layer provisioning.
- Request-scoped dependencies.
- Resource acquisition and release.

Ensure that application-wide dependencies are constructed once when their lifecycle permits it.

Avoid reconstructing application-wide service graphs for every request.

Preserve correct scope semantics.

## C. Fiber and concurrency architecture

Investigate whether the framework creates unnecessary fibers or introduces unnecessary scheduling boundaries.

Examine:

- Parent-child Fiber relationships.
- Request cancellation.
- Concurrent request execution.
- Fork and join operations.
- Fiber supervision.
- FiberRef propagation.
- Async callbacks.
- Interruption responsiveness.

Do not reduce Fiber creation blindly.

Measure the trade-offs between concurrency overhead, isolation, cancellation and structured concurrency.

## D. Scope and resource lifecycle

Resource management is a major architectural advantage of Effect.

Optimize:

- Application scopes.
- Module scopes.
- Request scopes.
- Connection scopes.
- WebSocket session scopes.
- Messaging session scopes.
- Finalizer registration.
- Resource acquisition.
- Resource release.
- Interruption-triggered cleanup.

Preserve deterministic resource cleanup.

## E. Middleware and application composition

Investigate whether middleware composition creates repeated work during execution.

Explore precomposing Effect programs and application pipelines during setup.

Avoid unnecessary per-request:

- Array traversal.
- Closure creation.
- Context merging.
- Layer provisioning.
- Metadata resolution.
- Middleware lookup.
- Handler resolution.

Preserve middleware ordering, error propagation, interruption and finalization semantics.

## F. uWebSockets.js integration

Treat uWebSockets.js as the high-performance infrastructure adapter.

Investigate:

- Request lifecycle.
- Response lifecycle.
- Direct response writes.
- Corking.
- Backpressure.
- Connection abortion.
- Request cancellation.
- WebSocket lifecycle.
- WebSocket concurrency.
- Messaging lifecycle.
- Messaging concurrency.
- Buffer handling.
- Serialization.

Avoid unnecessary conversions between framework abstractions and native uWS primitives.

Preserve correct asynchronous response lifecycle behavior.

## G. V8 and memory behavior

Investigate:

- Object allocation.
- Hidden classes.
- Inline caches.
- Megamorphic call sites.
- Closure retention.
- String allocation.
- Buffer copying.
- Garbage collection.
- Memory retention.
- CPU profiling.

Only apply V8-specific optimizations when supported by measurements.

# 6. Benchmarking methodology

Build a reproducible benchmark suite.

Compare:

1. Bare uWebSockets.js.
2. Our framework with minimal Effect functionality.
3. Our framework with realistic Effect functionality.
4. NestJS + RxJS + Express.
5. NestJS + RxJS + Fastify.
6. Hono where useful as an additional lightweight reference.

The comparison must use equivalent application behavior.

Do not compare a minimal synchronous response against a fully scoped Effect request and call the result a framework benchmark.

Benchmark these scenarios:

### HTTP

- Plain text.
- JSON.
- Static routing.
- Dynamic routing.
- Route misses.
- Multiple middleware.
- Validation.
- Error handling.
- Request-scoped dependencies.

### WebSocket

- Text and binary message throughput and latency.
- JSON encoding/decoding and handler dispatch.
- Multiple middleware and per-message scoped resources.
- Concurrent connections and sustained message exchange.
- Backpressure and slow readers.
- Connection setup, disconnect interruption and session cleanup.

Use an equivalent NestJS WebSocket adapter, such as `ws`, with the same wire
protocol. Do not compare raw WebSocket frames with Socket.IO protocol traffic.

### Messaging

- Publication encoding and adapter submission.
- Consumption decoding, handler selection and dispatch.
- Multiple middleware and per-message scoped resources.
- Concurrent messages, ordering and bounded in-flight work.
- Typed failures, retries, acknowledgement and redelivery where supported.
- Cancellation, shutdown draining and resource cleanup.

Keep publication and consumption as distinct workloads. In-memory adapters
measure serialization and dispatch overhead, not broker throughput or durable
delivery. Broker-backed comparisons must use equivalent brokers, delivery
semantics, acknowledgement policies and client configuration.

### Effect execution

- Simple Effect completion.
- Async Effect completion.
- Typed failures.
- Fiber creation and completion.
- Concurrent Effects.
- Interruption.
- Scope acquisition and release.
- Layer composition.
- Service access.
- FiberRef access.

### Networking

- High concurrency.
- Large response bodies.
- Streaming.
- Backpressure.
- WebSocket throughput.
- WebSocket lifecycle.
- Aborted connections.

### Metrics

Collect:

- Requests per second.
- p50 latency.
- p95 latency.
- p99 latency.
- CPU utilization.
- CPU time per request.
- Allocated bytes per request.
- GC frequency.
- GC pause duration.
- Heap usage.
- Event loop utilization.
- Error rate.

Use repeatable experiments, proper warm-up, stable hardware, equivalent Node.js versions and documented load-generation settings.

Distinguish closed-loop and open-loop load testing.

Never claim a performance improvement without reproducible evidence.

### Report coverage

The comparison overview must visibly include HTTP, WebSocket and messaging,
with publication and consumption shown separately. Keep detailed rounds and
methodology available without overwhelming the overview.

Default to the latest passing run that measured all three capabilities when
available. Label partial runs, including HTTP-only Express comparisons, and
show missing capabilities as not measured. Never silently fill gaps with
results from older runs or combine incompatible transports or workloads.

# 7. Optimization workflow

Work in this order.

Phase 1: Understand the existing architecture.

Phase 2: Establish baseline benchmarks.

Phase 3: Profile the complete application lifecycle and request execution.

Phase 4: Identify the highest-impact bottlenecks.

Phase 5: Form explicit optimization hypotheses.

Phase 6: Implement one focused optimization at a time.

Phase 7: Run correctness and performance benchmarks.

Phase 8: Compare results against the baseline.

Phase 9: Keep, revise or revert the optimization.

Phase 10: Repeat until the remaining overhead is understood.

Establish baselines for all three capabilities before choosing optimization
priorities. Focused experiments may measure one capability, but shared runtime,
middleware or lifecycle changes require correctness and performance checks
across HTTP, WebSocket and messaging before being retained. Before reporting
framework-wide completion, refresh the full comparison and disclose every
remaining gap; an HTTP-only run cannot satisfy that gate.

For every optimization, document:

- The original implementation.
- The measured bottleneck.
- The underlying technical cause.
- The proposed change.
- The Effect semantics involved.
- The expected improvement.
- The actual measured improvement.
- Correctness and lifecycle risks.
- The trade-offs.

# 8. Critical restrictions

Do not:

1. Replace Effect with Promises as the framework's execution foundation.
2. Build a parallel custom DI system.
3. Replace Layers with a custom dependency container.
4. Replace Fibers with custom scheduling.
5. Remove structured concurrency.
6. Remove resource scopes.
7. Remove interruption or finalization.
8. Optimize benchmarks by bypassing Effect.
9. Remove existing framework features.
10. Introduce breaking public API changes without necessity.
11. Make speculative changes without profiling evidence.

You have freedom to redesign internal implementation details, data structures, execution pipelines and initialization mechanisms.

The public API and framework capabilities should remain intact.

# 9. Expected deliverables

Before making substantial code changes, produce:

1. An architecture analysis of the existing implementation.
2. A complete map of the application lifecycle.
3. A map of the Effect execution lifecycle.

These analyses must cover HTTP request execution, WebSocket connection and
message execution, and messaging publication and consumption, including their
shared runtime mechanisms and their distinct scope ownership.

# 10. Effex vs NestJS: methodology

For each workload:

1. Implement it using the existing framework.
2. Implement the equivalent application using NestJS.
3. Match business logic, data access, validation, authentication and response behavior.
4. Match infrastructure configuration, including database, cache, connection pools and network settings.
5. Verify functional equivalence before measuring performance.
   Use the appropriate NestJS adapters and ecosystem integrations. For example, use Fastify where it is a relevant transport comparison, while retaining Express as another baseline where appropriate.

The comparison must distinguish framework overhead from transport overhead.
