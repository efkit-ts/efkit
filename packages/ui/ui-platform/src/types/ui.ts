import type {
  DIContainer,
  InvocationResult,
  ModuleClass,
  ModuleLifecycle,
} from "@efkit/core/contracts";
import type { Effect } from "effect";

/**
 * What runs as one operation: an Effect, a generator that yields what it reads, or a promise
 * or value that settles as it is.
 */
export type UiWork<A> =
  | Effect.Effect<A, unknown, unknown>
  | Generator<unknown, A, unknown>
  | PromiseLike<A>
  | A;

/** Where a component runs Effects: its module's environment on the server, a Layer in the browser. */
export interface UiEnvironment {
  /**
   * Runs one piece of work as one operation. A generator reads with `yield*`, an Effect reads the
   * services the owner can see. The scope closes when the call settles or `signal` aborts.
   */
  run<A>(work: () => UiWork<A>, signal?: AbortSignal): Promise<A>;
}

/** A component native to the renderer; `@Page` and `@Layout` pair its module with it. */
export type UiComponent = (props: never) => unknown;

export interface UiViewComponent {
  readonly component: UiComponent;
  readonly environment: UiEnvironment;
}

export interface UiPageProps<Data = unknown> {
  readonly params: Readonly<Record<string, string>>;
  /** What this page's `load()` returned. */
  readonly data: Data;
  /** What each parent page's `load()` returned, outermost page first. */
  readonly parents: readonly unknown[];
}

/** One matched page, ready for the renderer: its layouts outermost first, then the page. */
export interface UiView {
  readonly layouts: readonly UiViewComponent[];
  readonly page: UiViewComponent & { readonly props: UiPageProps };
}

export interface UiDocument {
  readonly head: string;
  readonly body: string;
}

/**
 * What a component runtime gives the UI, as the host provides it: how it renders a page, and
 * how it serves the server actions its browser code calls. Pages, routes, `load()` and nesting
 * are the UI's own.
 */
export interface UiPlatformContract {
  render(view: UiView, signal: AbortSignal): Promise<UiDocument>;
  /**
   * Serves one server action: the hash the browser posted, its request, and the environment of
   * the page the browser is on, when it named one.
   */
  call?(hash: string, request: Request, environment: UiEnvironment | undefined): Promise<Response>;
}

/** What `load()` and the component of one page learn about the request. */
export interface UiPageInput {
  /** The page's route, as declared. */
  readonly path: string;
  readonly params: Readonly<Record<string, string>>;
  readonly request: Request;
  /** What each parent page's `load()` returned, outermost page first. */
  readonly parents: readonly unknown[];
}

/** A page module: a module that pairs one component with a route and an optional server-side `load()`. */
export interface UiPageModule<Data = unknown> extends ModuleLifecycle {
  load?(input: UiPageInput): InvocationResult<Data>;
}

export interface UiPageOptions {
  /** The route, as `@Get` takes it; under the `parent` page's route when `parent` is given. */
  readonly path: string;
  readonly layout?: ModuleClass;
  /** The page whose route this page's route extends and whose `load()` runs first. */
  readonly parent?: ModuleClass;
}

export interface UiPageDefinition extends UiPageOptions {
  readonly component: UiComponent;
  /** The route `@UseUi` serves the page on. */
  readonly route: string;
  /** The page module's own container view; Efkit binds it when it constructs the page. */
  readonly container: (page: UiPageModule) => DIContainer;
}

export interface UiLayoutOptions {
  readonly parent?: ModuleClass;
}

export interface UiLayoutDefinition extends UiLayoutOptions {
  readonly component: UiComponent;
  /** The layout module's own container view; Efkit binds it when it constructs the layout. */
  readonly container: (layout: object) => DIContainer;
}

/** A page to mount: its module and its full route. */
export interface UiRouteSource {
  readonly page: ModuleClass;
  readonly route: string;
}

export interface UiRoute {
  /** The full route: each parent page's path, then the page's own. */
  readonly path: string;
  readonly pattern: RegExp;
  readonly keys: readonly string[];
  readonly specificity: number;
  readonly page: ModuleClass;
}

export interface UiRouteMatch {
  readonly route: UiRoute;
  readonly params: Readonly<Record<string, string>>;
}

/** What `@UseUi` takes: the pages to mount, and the path every page's route sits under. */
export interface UiOptions {
  /** The mount path; `/` when omitted. Each page's route must be under it. */
  readonly path?: string;
  readonly pages: readonly ModuleClass[];
}

/** What `@UseUi` registers with `UiModule`: the pages it mounts, under `path`. */
export interface UiModuleOptions {
  readonly path?: string;
  readonly pages?: readonly ModuleClass[];
}
