import type { FileSystem } from "effect";
import { Effect } from "effect";
import { schemaLimits } from "../../../config/schema-limits.js";
import { SchemaSource } from "../../../contracts/abstracts/schema-source.abstract.js";

/** Reads a schema from an HTTP URL or from the platform's `FileSystem`. */
export class PlatformSchemaSource extends SchemaSource {
  constructor(
    private readonly fs: FileSystem.FileSystem,
    private readonly timeout: number = schemaLimits.timeout,
  ) {
    super();
  }

  async read(location: string, header?: string) {
    if (
      header !== undefined &&
      (header.indexOf(":") <= 0 || !header.slice(0, header.indexOf(":")).trim())
    ) {
      throw new Error('--header must look like "Name: value"');
    }
    if (/^https?:\/\//i.test(location)) {
      return this.download(location, header);
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(location) && !/^[a-z]:[\\/]/i.test(location)) {
      throw new Error(`unsupported schema location "${location}"`);
    }
    try {
      return await this.fs.readFileString(location).pipe(Effect.runPromise);
    } catch (cause) {
      throw new Error(`cannot read ${location}`, { cause });
    }
  }

  private async download(location: string, header?: string) {
    const headers = new Headers();
    if (header !== undefined) {
      const separator = header.indexOf(":");
      if (separator <= 0 || !header.slice(0, separator).trim()) {
        throw new Error('--header must look like "Name: value"');
      }
      try {
        headers.set(header.slice(0, separator).trim(), header.slice(separator + 1).trim());
      } catch {
        throw new Error("Invalid --header name or value");
      }
    }
    try {
      const response = await fetch(location, {
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeout),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      if (Number(response.headers.get("content-length")) > schemaLimits.download) {
        await response.body?.cancel();
        throw new Error("larger than 10 MiB");
      }
      if (!response.body) {
        return "";
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let total = 0;
      let text = "";
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) {
            break;
          }
          total += part.value.byteLength;
          if (total > schemaLimits.download) {
            await reader.cancel();
            throw new Error("larger than 10 MiB");
          }
          text += decoder.decode(part.value, { stream: true });
        }
        return text + decoder.decode();
      } finally {
        reader.releaseLock();
      }
    } catch (cause) {
      throw new Error(
        `cannot download ${location}: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      );
    }
  }
}
