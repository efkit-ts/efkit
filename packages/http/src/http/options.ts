import type {
  HttpCorsOptions,
  HttpModuleOptions,
  HttpRateLimitOptions,
  HttpStaticOptions,
} from "../types/http.js";

function validateCorsLists(config: HttpCorsOptions) {
  for (const key of [
    "allowedOrigins",
    "allowedMethods",
    "allowedHeaders",
    "exposedHeaders",
  ] as const) {
    const value = config[key];
    if (
      value !== undefined &&
      (!Array.isArray(value) || value.some((entry) => typeof entry !== "string"))
    ) {
      throw new TypeError(`HTTP CORS ${key} must be an array of strings`);
    }
  }
}

function validateCors(config: HttpCorsOptions | undefined) {
  if (config !== undefined) {
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      throw new TypeError("HTTP CORS options must be an object");
    }
    validateCorsLists(config);
    if (config.credentials !== undefined && typeof config.credentials !== "boolean") {
      throw new TypeError("HTTP CORS credentials must be a boolean");
    }
    if (config.maxAge !== undefined && (!Number.isFinite(config.maxAge) || config.maxAge < 0)) {
      throw new TypeError("HTTP CORS maxAge must be a nonnegative finite number");
    }
    if (
      config.credentials &&
      (!config.allowedOrigins?.length || config.allowedOrigins.includes("*"))
    ) {
      throw new TypeError("HTTP CORS credentials require explicit allowed origins");
    }
  }
}

function validateStaticPath(files: HttpStaticOptions) {
  if (
    files.prefix !== undefined &&
    (typeof files.prefix !== "string" ||
      !files.prefix.startsWith("/") ||
      files.prefix.includes("//") ||
      /[?#{}*:\\%\s]/.test(files.prefix) ||
      files.prefix.split("/").some((part) => part === "." || part === ".."))
  ) {
    throw new TypeError("HTTP static prefix must be an absolute path");
  }
  if (
    files.index !== undefined &&
    (typeof files.index !== "string" ||
      files.index.length === 0 ||
      files.index === "." ||
      files.index === ".." ||
      /[/\\\0]/.test(files.index))
  ) {
    throw new TypeError("HTTP static index must be a filename");
  }
}

function validateStatic(files: HttpStaticOptions | undefined) {
  if (files !== undefined) {
    if (typeof files !== "object" || files === null || Array.isArray(files)) {
      throw new TypeError("HTTP static options must be an object");
    }
    if (typeof files.root !== "string" || files.root.length === 0) {
      throw new TypeError("HTTP static root must be a nonempty string");
    }
    validateStaticPath(files);
    if (files.spa !== undefined && typeof files.spa !== "boolean") {
      throw new TypeError("HTTP static spa must be a boolean");
    }
    if (files.cacheControl !== undefined && typeof files.cacheControl !== "string") {
      throw new TypeError("HTTP static cacheControl must be a string");
    }
    if (
      files.mimeTypes !== undefined &&
      (typeof files.mimeTypes !== "object" ||
        files.mimeTypes === null ||
        Array.isArray(files.mimeTypes) ||
        Object.values(files.mimeTypes).some((value) => typeof value !== "string"))
    ) {
      throw new TypeError("HTTP static mimeTypes must map extensions to strings");
    }
  }
}

function validateRateLimit(limit: HttpRateLimitOptions | undefined) {
  if (limit !== undefined) {
    if (typeof limit !== "object" || limit === null || Array.isArray(limit)) {
      throw new TypeError("HTTP rate limit options must be an object");
    }
    if (!Number.isSafeInteger(limit.limit) || limit.limit <= 0) {
      throw new TypeError("HTTP rate limit must be a positive safe integer");
    }
    if (!Number.isFinite(limit.windowMs) || limit.windowMs < 1) {
      throw new TypeError("HTTP rate limit windowMs must be at least one millisecond");
    }
  }
}

export function httpFeatures(options: readonly (HttpModuleOptions | undefined)[]) {
  const cors = options.flatMap((option) => (option?.cors === undefined ? [] : [option.cors]));
  const statics = options.flatMap((option) =>
    option?.static === undefined ? [] : [option.static],
  );
  const limits = options.flatMap((option) =>
    option?.rateLimit === undefined ? [] : [option.rateLimit],
  );
  if (cors.length > 1 || statics.length > 1 || limits.length > 1) {
    throw new Error("HTTP CORS, static and rate limit options can each be configured only once");
  }

  const config = cors[0];
  const files = statics[0];
  const limit = limits[0];
  validateCors(config);
  validateStatic(files);
  validateRateLimit(limit);
  return { cors: config, static: files, rateLimit: limit };
}
