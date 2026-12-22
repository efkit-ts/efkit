import type {
  ApplicationHookContext,
  ConfiguredModule,
  LazyOptions,
  ModuleClass,
  ModuleContext,
  ModuleLifecycle,
  Token,
} from "@efkit/core/contracts";
import { Module, serviceKey } from "@efkit/core";
import { createToken } from "@efkit/core/extension";
import { EventBus, EventModule } from "@efkit/events";
import { schemaMetadata } from "@efkit/schema";
import type { UploadRoutePlan } from "./services/upload-dispatcher.js";
import type { UploadStorage } from "./types/upload-storage.js";
import type { UploadModuleOptions, UploadPlan, UseUploadOptions } from "./types/upload.js";
import { LocalUploadStorage } from "./services/local-upload-storage.js";
import { UploadDispatcher } from "./services/upload-dispatcher.js";
import { uploadStorage } from "./services/upload-storage.js";

const defaultField = "files";
const defaultMaxFileSize = 10 * 1024 * 1024;

function planFor(settings: UseUploadOptions, response: UploadPlan["response"]): UploadPlan {
  const mimeTypes = settings.allowedMimeTypes;
  return {
    field: settings.field ?? defaultField,
    limits: {
      maxFileSize: settings.maxFileSize ?? defaultMaxFileSize,
      // `MultipartUploads` reads an empty allowlist as "no type is allowed".
      ...(mimeTypes?.length ? { allowedMimeTypes: mimeTypes } : {}),
    },
    response,
  };
}

/** The adapter one use selected: the token the module bound, else local storage in a trusted directory. */
function adapterFor(settings: UseUploadOptions) {
  const { adapter, directory } = settings;
  return {
    *use(): Generator<unknown, UploadStorage<unknown>, unknown> {
      if (adapter !== undefined) {
        return uploadStorage(yield* serviceKey(adapter));
      }
      if (typeof directory !== "string" || directory === "") {
        throw new TypeError("UseUpload requires an adapter token or a trusted directory");
      }
      return new LocalUploadStorage(directory);
    },
  };
}

@Module({ deps: [EventModule] })
export class UploadModule implements ModuleLifecycle<UploadModuleOptions> {
  readonly #dispatchers: Token<UploadDispatcher>[] = [];

  static configure(
    options: LazyOptions<UploadModuleOptions>,
  ): ConfiguredModule<typeof UploadModule, UploadModuleOptions> {
    return { module: UploadModule, options };
  }

  onStartupInit(module: ModuleContext<UploadModuleOptions>, app: ApplicationHookContext) {
    // Each declaring module gets one dispatcher for all of its upload routes.
    const dispatchers = new Map<
      ModuleClass,
      { readonly token: Token<UploadDispatcher>; readonly routes: Map<object, UploadRoutePlan> }
    >();
    for (const use of module.uses) {
      const { route, storage, response, applied, settings } = use.options!;
      const responses = app.metadata.get(schemaMetadata.responses, use.owner) ?? [];
      if (responses.some((item) => !applied.includes(item))) {
        throw new Error(
          `${use.owner.name} declares a response above @UseUpload: declare @Response below it, so the upload route applies it`,
        );
      }
      const adapter = createToken<UploadStorage<unknown>>(`upload/adapter:${use.owner.name}`);
      module.useLayer({ token: adapter, ...adapterFor(settings) }, use);
      module.useLayer(
        {
          token: storage,
          *use() {
            return new storage(yield* serviceKey(adapter));
          },
        },
        use,
      );
      let dispatcher = dispatchers.get(use.owner);
      if (!dispatcher) {
        const token = createToken<UploadDispatcher>(`upload/dispatcher:${use.owner.name}`);
        dispatcher = { token, routes: new Map() };
        dispatchers.set(use.owner, dispatcher);
        this.#dispatchers.push(token);
        module.useLayer({ token, use: new UploadDispatcher(dispatcher.routes) }, use);
      }
      dispatcher.routes.set(route, {
        storage,
        owner: use.owner,
        plan: planFor(settings, response),
      });
      const selected = dispatcher.token;
      module.useLayer(
        {
          token: route,
          *use() {
            return new route(yield* serviceKey(selected));
          },
        },
        use,
      );
    }
  }

  onStartupStart(module: ModuleContext<UploadModuleOptions>) {
    // Every provider is acquired: the bus exists, and a request finds it connected.
    const bus = module.get(EventBus);
    for (const token of this.#dispatchers) {
      module.get(token).connect(bus);
    }
  }
}
