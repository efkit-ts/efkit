import type { Config, WindowLike } from "dompurify";
import type { ServerOptions } from "react-dom/server";

export interface ReactRendererOptions {
  readonly render?: ServerOptions;
  readonly sanitize?: {
    readonly window: WindowLike;
    readonly policy?: Config;
  };
}
