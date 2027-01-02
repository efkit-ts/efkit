import type { InvocationResult, ModuleClass } from "@efkit/core/contracts";
import type { EventContext } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import type { Context, Effect, Schema } from "effect";
import type { Any as AnyRoute, ParamFields, SearchFields } from "effect/ui/Route";
import type { RoutePattern } from "../router/route-pattern.js";

/**
 * What runs as one operation: an Effect, a generator that yields what it reads, or a promise
 * or value that settles as it is.
 */
export type Work<A> =
  | Effect.Effect<A, unknown, unknown>
  | Generator<unknown, A, unknown>
  | PromiseLike<A>
  | A;

/** Where a component runs Effects: its module's environment on the server, a Layer in the browser. */
export interface Environment {
  /**
   * Runs one piece of work as one operation. A generator reads with `yield*`, an Effect reads the
   * services the owner can see. The scope closes when the call settles or `signal` aborts.
   */
  run<A>(work: () => Work<A>, signal?: AbortSignal): Promise<A>;
  /**
   * Resolves a service from the page environment synchronously, when it is already built: the
   * browser's Layer context, or the server's projected module context.
   */
  resolve<I, S>(token: Context.Key<I, S>): S | undefined;
}

/** A component native to the renderer; `@Page`, `@Layout` and `@Slot` pair their module with it. */
export type UiComponent = (props: never) => unknown;

/** A renderer-native component class, such as a LitElement subclass. */
export type UiComponentConstructor = abstract new (...args: never[]) => unknown;

/** What the runtime renders a level with: the component and the environment it runs in. */
export interface UiViewComponent {
  readonly component: UiComponent;
  readonly environment: Environment;
}

/** What a slot's component receives: its own data and the host's params. */
export interface SlotProps<Data = unknown> {
  readonly data: Data;
  readonly params: Readonly<Record<string, string>>;
}

/** A slot the renderer renders for its host: its component, its environment and its props. */
export type UiSlotView = UiViewComponent & { readonly props: SlotProps };

/** Each slot of a host by name; the renderer turns each into what its markup renders. */
export type SlotsOf<Names extends string> = { readonly [K in Names]: unknown };

/**
 * A page's component: its data, the route's params, the layouts' data, and its slots. `Slots`
 * names the slots the page declares, `Parents` the data of the layouts it renders inside.
 */
/**
 * What a page's component learns about the request beyond its params, the same on the server
 * and in the browser: the request's URL and its query. Anything else a `handle()` needs from the
 * handler's context stays on the server, through `event`.
 */
export interface PageContext {
  /** The request's absolute URL. */
  readonly url: string;
  /** The query string, each name once; the last value of a repeated name wins. */
  readonly query: Readonly<Record<string, string>>;
}

/**
 * A page's props when its route is an `effect/ui` `Route`: `params` and `search` are what the
 * route's Schemas decode, and `handle()` reads them the same way.
 */
export type PageRouteProps<
  Route extends AnyRoute,
  Data = unknown,
  Slots extends string = never,
  Parents extends readonly unknown[] = [],
> = Omit<PageProps<Data, Slots, Parents>, "params" | "search"> & {
  readonly params: Schema.Struct.Type<ParamFields<Route>>;
  readonly search: Schema.Struct.Type<SearchFields<Route>>;
};

export interface PageProps<
  Data = unknown,
  Slots extends string = never,
  Parents extends readonly unknown[] = [],
> {
  readonly params: Readonly<Record<string, string>>;
  /** What this page's `handle()` returned. */
  readonly data: Data;
  /** What each layout's `handle()` returned, outermost layout first. */
  readonly parents: Parents;
  readonly context: PageContext;
  /** What the route's Schemas decode from the query, when the page's route is an `effect/ui` `Route`. */
  readonly search?: Readonly<Record<string, unknown>>;
  readonly slots: SlotsOf<Slots>;
}

/**
 * A layout's component: its own data, the outer layouts', the level inside it, and its slots. A
 * layout is shared by every page under its path, so it is given no page's params: it reads the
 * page it is on through `useRouter()`.
 */
export interface LayoutProps<
  Data = unknown,
  Slots extends string = never,
  Parents extends readonly unknown[] = [],
> {
  /** What this layout's `handle()` returned. */
  readonly data: Data;
  /** What each outer layout's `handle()` returned, outermost first. */
  readonly parents: Parents;
  /** The page, or the layout inside this one; the runtime renders it. */
  readonly children: unknown;
  readonly slots: SlotsOf<Slots>;
}

/** A page's level as the renderer renders it: the component, its environment and its props. */
export type UiPageView = UiViewComponent & {
  readonly props: Omit<PageProps<unknown, never, readonly unknown[]>, "slots"> & {
    readonly slots: Readonly<Record<string, UiSlotView>>;
  };
};

/** Where a slot page renders: the page behind it, if any, and the page or layout that owns the slot. */
export interface UiSlotHost {
  /** The page that stays on screen: the nearest page whose route is a prefix of the slot page's. */
  readonly background?: UiClass;
  /** The page or layout that lists the slot's name and renders the slot page. */
  readonly owner: { readonly kind: "page" | "layout"; readonly module: UiClass };
}

/** A page that renders as a named slot of its host, as the renderer renders it. */
export interface UiSlottedPage {
  /** The slot of the host the page fills. */
  readonly name: string;
  /** The page, with its own props. */
  readonly page: UiPageView;
  /** The depth of the layout that owns the slot; absent when `UiView.page` owns it. */
  readonly layout?: number;
}

/**
 * One matched page, ready for the renderer: the layouts its route sits under, and the page. A
 * slot page's view is the page behind it as `page`, when there is one, with the slot page in
 * `slotted`, in the slot of its owner.
 */
export interface UiView {
  /** The matched page's declared route; absent for an error page. */
  readonly route?: string;
  readonly layouts: readonly (UiViewComponent & {
    readonly props: Omit<LayoutProps<unknown, never, readonly unknown[]>, "slots"> & {
      readonly slots: Readonly<Record<string, UiSlotView>>;
    };
  })[];
  /** The page the route renders, or the page behind a slot page; absent when there is none. */
  readonly page?: UiPageView;
  readonly slotted?: UiSlottedPage;
}

/** The server functions a build compiled out of components, by root-relative module path, and each module's exports by name. */
export type ServerFunctions = Record<string, Record<string, (...args: never[]) => unknown>>;

/** What a build gives the server entry for the browser: the entry's scripts and the stylesheets, by address. */
export interface UiAssets {
  readonly scripts: readonly string[];
  readonly styles: readonly string[];
}

/** The document around a streamed render: what comes before the head content, between it and the body, and after the body. */
export interface UiStreamTemplate {
  readonly before: string;
  readonly between: string;
  readonly after: string;
  /** The page's head tags and payload script, for a runtime that writes the whole document itself. */
  readonly payloadScript: string;
  /** The tags of the browser's scripts and stylesheets, which the document's head carries before the payload script. */
  readonly assets: string;
}

/** A streamed render: the bytes as they are written, and the error the shell failed with, if it did. */
export interface UiStream {
  readonly body: ReadableStream<Uint8Array>;
  readonly error?: unknown;
}

export interface UiDocument {
  readonly head: string;
  readonly body: string;
}

/**
 * What a component runtime gives the UI, as the host provides it: how it renders a page, and
 * how it serves the server functions its browser code calls. Pages, routes, `handle()` and
 * nesting are the UI's own.
 */
export interface UiPlatformContract {
  /** The document's language, written as `<html lang>` around each page, whole or streamed. */
  readonly lang?: string;
  render(view: UiView, signal: AbortSignal): Promise<UiDocument>;
  /**
   * Renders the page as a stream, when the runtime can: the document's frame comes from the
   * template, the shell is written as soon as it is ready, and what is still pending (a `@try`
   * block waiting on a query) follows as it settles. Without it the page is `render`ed whole.
   * `signal` aborts the rendering, which the platform does when the client goes away.
   */
  stream?(view: UiView, template: UiStreamTemplate, signal: AbortSignal): Promise<UiStream>;
  /**
   * Serves one server function: the hash the browser posted, its request, and the environment of
   * the page the browser is on, when it named one.
   */
  call?(hash: string, request: Request, environment: Environment | undefined): Promise<Response>;
}

/** What the `handle()` of a page or a layout learns about the request. */
export interface PageInput {
  /** The page's route, as declared. */
  readonly path: string;
  /** The route's params: strings, or what its Schemas decode when it is an `effect/ui` `Route`. */
  readonly params: Readonly<Record<string, string>>;
  /** What the route's Schemas decode from the query; absent for a route given as a path. */
  readonly search?: Readonly<Record<string, unknown>>;
  readonly request: Request;
  /** The handler's context, on the server only: the event, what middleware set, the store. */
  readonly event: HttpEventContext;
  /** What each outer layout's `handle()` returned, outermost first; undefined for one without. */
  readonly parents: readonly unknown[];
}

/** What the `handle()` of a layout learns: its path, the request, and what the layouts above it loaded. */
export interface LayoutInput {
  /** The layout's path, as declared. */
  readonly path: string;
  readonly request: Request;
  /** The handler's context, on the server only: the event, what middleware set, the store. */
  readonly event: HttpEventContext;
  /** What each outer layout's `handle()` returned, outermost first; undefined for one without. */
  readonly parents: readonly unknown[];
}

/**
 * What a slot's `handle()` learns: the params of the page that hosts it (none for a slot of a
 * layout), the request, and the handler's context.
 */
export interface SlotInput {
  readonly params: Readonly<Record<string, string>>;
  readonly request: Request;
  readonly event: HttpEventContext;
}

/** A page, a layout, a slot or an action: the class Efkit mounts. */
export type UiClass = ModuleClass;

/** What a page's `handle()` receives: `input` is what it learns about the request. */
export type PageEvent = EventContext<PageInput>;

/** What a layout's `handle()` receives. */
export type LayoutEvent = EventContext<LayoutInput>;

/** What a slot's `handle()` receives. */
export type SlotEvent = EventContext<SlotInput>;

/** A page: a handler that pairs one component with a route; `handle` is its server-side load. */
export interface PageHandler<Data = unknown> {
  handle?(context: PageEvent): InvocationResult<Data>;
}

/** A layout: a handler that pairs one component with a route prefix; `handle` is its load. */
export interface LayoutHandler<Data = unknown> {
  handle?(context: LayoutEvent): InvocationResult<Data>;
}

/** A slot: a handler that pairs one component with a name, rendered by its host; `handle` is its load. */
export interface SlotHandler<Data = unknown> {
  handle?(context: SlotEvent): InvocationResult<Data>;
}

/** An `effect/ui` `Route`: a path template and the Schemas of its params and search. */
export type RouteDefinition = AnyRoute;

/** A `<meta>` tag of a page's head: named, or an Open Graph `property`. */
export type PageMeta =
  | { readonly name: string; readonly content: string }
  | { readonly property: string; readonly content: string };

/** A `<link>` tag of a page's head, such as its `canonical` address. */
export interface PageLink {
  readonly rel: string;
  readonly href: string;
}

/** What a page writes into the document's head: its title, `<meta>` and `<link>` tags. */
export interface PageHead {
  readonly title?: string;
  readonly meta?: readonly PageMeta[];
  readonly links?: readonly PageLink[];
}

export interface PageOptions<Props = never> {
  /** The route, as `@Get` takes it; `:name?` makes a param optional. */
  readonly path: string;
  /** The route's Schemas, when the page was declared with an `effect/ui` `Route`. */
  readonly route?: AnyRoute;
  /** The names of the slots the page renders: `@Slot` modules, or pages declared `asSlot` under it. */
  readonly slots?: readonly string[];
  /**
   * Makes the page a slot page: it renders as the slot of this name of the first page or layout
   * that lists the name in `slots`, looking from the nearest page whose route is a prefix of its
   * own outward through the layouts above it. That page, when there is one, stays on screen.
   */
  readonly asSlot?: string;
  /**
   * With `"shown"`, a slot page the browser opens stays over the page it is showing, inside that
   * page's layouts, when that page or a layout above it lists the slot. A full load, or a shown
   * page that no owner of the slot renders, falls back to the nearest prefix page.
   */
  readonly behind?: "shown";
  /**
   * The page's head, or what makes it from the props its component receives. The server writes
   * it into the document and the browser replaces it on every navigation; a page without one
   * leaves the head to its components.
   */
  readonly head?: PageHead | ((props: Props) => PageHead);
}

/** What an error page's component receives: a page's usual props, and the status it shows. */
export interface ErrorPageProps extends PageProps<undefined> {
  /** The response status the page is written with. */
  readonly status: number;
}

/** What an error page answers: a status, every status of a class (`4xx`), an error class, or all. */
export type ErrorMatch =
  | { readonly kind: "status"; readonly status: number }
  | { readonly kind: "range"; readonly first: number }
  | { readonly kind: "type"; readonly type: abstract new (...args: never[]) => unknown }
  | { readonly kind: "any" };

/** An error page: its component, what it answers, and the status it writes when it names one. */
export interface UiErrorPageDefinition {
  readonly component: UiComponent;
  readonly match: ErrorMatch;
  readonly status?: number | undefined;
}

/** What a mounted route knows of where it is mounted: its module, and the prefix of its path. */
export interface UiMounted {
  /** The module whose `@UseUi` mounts the route: its handlers run in this module's scope. */
  readonly owner: ModuleClass;
  /** The `@UseUi` prefix, already part of `path`. */
  readonly prefix: string;
}

export interface UiPageDefinition extends PageOptions {
  readonly component: UiComponent;
}

export interface LayoutOptions {
  /** The route prefix: a static absolute path. Every page whose route sits under it renders inside. */
  readonly path: string;
  /**
   * Wraps only the pages whose route is `path` itself, trailing optional params aside, not the
   * pages under it: a shell for one page, or one page with its optional variants.
   */
  readonly exact?: boolean;
  /** The names of the slots the layout renders: `@Slot` modules, or pages declared `asSlot`. */
  readonly slots?: readonly string[];
}

export interface UiLayoutDefinition extends LayoutOptions {
  readonly component: UiComponent;
}

export interface UiSlotDefinition {
  /** The slot's handler class. */
  readonly module: UiClass;
  /** The name a host lists in `slots` and reads under `props.slots`. */
  readonly name: string;
  readonly component: UiComponent;
}

/** A page to serve: its module and its route. */
export interface UiRouteSource {
  readonly page: UiClass;
  readonly route: string;
}

export interface UiRoute extends RoutePattern {
  /** The page's route. */
  readonly path: string;
  readonly page: UiClass;
}

export interface UiRouteMatch {
  readonly route: UiRoute;
  readonly params: Readonly<Record<string, string>>;
}

/** The namespace of a file: its exports, from which the pages and layouts are taken. */
export type UiRouteNamespace = Readonly<Record<string, unknown>>;

/** What `@UseUi` takes: the pages, layouts and slots to mount under its prefix, and its actions. */
export interface UiOptions {
  /** The handlers marked `@Action`, which a component calls with `useDispatcher`. */
  readonly actions?: readonly UiClass[];
  /**
   * The pages, layouts and slots: their handler classes, or the namespaces of the files that
   * export them (`import * as pages from "./pages"`), where each exported class marked `@Page`,
   * `@Layout` or `@Slot` is taken. A glob string or a `RegExp` is replaced by the Vite plugin with
   * the namespaces of the files it matches: a glob as `import.meta.glob` reads it, a `RegExp`
   * against each file's path from the project root, such as `/src/users/users.pages.ts`.
   */
  readonly routes: string | RegExp | readonly (UiClass | UiRouteNamespace)[];
  /**
   * Headers added to this module's pages, over the application's `http.headers`: the `headers`
   * option of the `UseHttp` the pages are served through.
   */
  readonly headers?: Readonly<Record<string, string>>;
}

/** What `@UseUi` registers with `UiModule`: the routes it mounts, under `prefix`. */
export interface UiModuleOptions {
  readonly prefix: string;
  readonly routes: readonly UiClass[];
  readonly actions?: readonly UiClass[];
}
