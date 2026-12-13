import type { LazyOptions } from "@efkit/core";
import { lazy } from "@efkit/core/extension";
import { Effect, FileSystem, Option } from "effect";
import type { EmailRendererOptions } from "../types/email-renderer.js";

/** The stylesheet the options append to the email sheet: the text of the CSS file they name. */
export function* stylesheet(
  options: LazyOptions<EmailRendererOptions>,
): Generator<unknown, string | undefined, unknown> {
  const { cssFile } = yield* lazy(options);
  if (cssFile === undefined) {
    return undefined;
  }
  if (typeof cssFile !== "string" || cssFile === "") {
    throw new TypeError("The email renderer cssFile must be a path to a CSS file");
  }
  const files = yield* Effect.serviceOption(FileSystem.FileSystem);
  if (Option.isNone(files)) {
    throw new Error(
      "The email renderer reads cssFile through Effect's FileSystem: provide NodeServices.layer, or the layer of the host platform, in the host",
    );
  }
  return yield* files.value.readFileString(cssFile);
}
