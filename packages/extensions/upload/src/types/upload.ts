import type { Token } from "@efkit/core/contracts";
import type { EventContext } from "@efkit/events";
import type { UploadLimits, UseHttpOptions } from "@efkit/http";
import type { DeclaredResponse } from "@efkit/schema";
import type { FileStorage } from "@efkit/storage";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";
import type { UploadDispatcher } from "../services/upload-dispatcher.js";
import type { UploadRoute } from "../services/upload-route.js";
import type { UploadStorageHandler } from "../services/upload-storage-handler.js";
import type { UploadStorage } from "../types/upload-storage.js";

/** One file as the multipart body carried it. */
export interface UploadFile {
  /** The multipart field the file arrived in. */
  readonly field: string;
  /** The name the multipart part declared. */
  readonly name: string;
  /** The content type the client declared. */
  readonly contentType: string;
  /** The bytes to store. */
  readonly content: Stream.Stream<Uint8Array, unknown>;
}

/** The file the storage handler saved. */
export interface SavedUpload {
  /** The key the adapter returned. Local storage returns a path: keep it out of responses. */
  readonly key: string;
  /** The name the file was stored under. */
  readonly name: string;
  readonly field: string;
  readonly contentType: string;
  /** The stored size in bytes. */
  readonly size: number;
}

/** The context of one file's `UploadLifecycle` event. */
export interface UploadContext extends EventContext<UploadFile> {
  /** The scope that owns the saved file; it closes when the request completes, fails or is interrupted. */
  readonly scope: Scope.Scope;
  /** The name the file is stored under: the part's name, until `file-name` middleware replaces it. */
  name: string;
  /** This file's entry in the route response. `response` middleware may assign it; the route otherwise writes the saved result without its key. */
  response: unknown;
}

export interface UseUploadOptions extends Pick<UseHttpOptions, "middleware" | "errorHandlers"> {
  /** The multipart field that carries the files; `files` by default. Files in other fields are skipped. */
  readonly field?: string;
  /** The largest accepted file in bytes; 10 MiB by default. A larger file answers 413. */
  readonly maxFileSize?: number;
  /** The MIME types a file may have, detected from its content. Empty by default, which accepts every file; another type answers 415. */
  readonly allowedMimeTypes?: readonly string[];
  /** A token the declaring module binds to a `FileStorage`. An `UploadStorage` receives the selected name. */
  readonly adapter?: Token<FileStorage<unknown>>;
  /** An existing, trusted directory for the built-in local storage. Required without `adapter`. */
  readonly directory?: string;
}

/** What one upload route accepts and how it answers. */
export interface UploadPlan {
  /** The multipart field that carries the files. */
  readonly field: string;
  readonly limits: UploadLimits;
  /** `default` answers 201 with `{ files }`; `json` hands `{ files, fields }` to the declared response; `raw` returns the one file's response content as it is. */
  readonly response: "default" | "json" | "raw";
}

/** The route class `UseUpload` generates: it takes the dispatcher of the module's upload routes. */
export type UploadRouteClass = new (dispatcher: UploadDispatcher) => UploadRoute;

/** The storage handler class `UseUpload` generates: it takes the selected adapter. */
export type UploadStorageClass = new (storage: UploadStorage<unknown>) => UploadStorageHandler;

export interface UploadModuleOptions {
  readonly route: UploadRouteClass;
  readonly storage: UploadStorageClass;
  readonly response: UploadPlan["response"];
  /** The response declarations the decorator applied to the route. */
  readonly applied: readonly DeclaredResponse[];
  readonly settings: UseUploadOptions;
}
