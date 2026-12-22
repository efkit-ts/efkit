/** One entry of Vite's build manifest. */
export interface ManifestChunk {
  readonly file: string;
  readonly isEntry?: boolean;
  readonly css?: readonly string[];
  readonly imports?: readonly string[];
}

/** The script and the stylesheets of the browser entry, with those of the chunks it imports. */
export function manifestAssets(manifest: Readonly<Record<string, ManifestChunk>>, base: string) {
  const entry = Object.values(manifest).find((chunk) => chunk.isEntry);
  if (!entry) {
    throw new Error("The browser build has no entry chunk");
  }
  const styles = new Set<string>();
  const seen = new Set<ManifestChunk>();
  const visit = (chunk: ManifestChunk) => {
    if (seen.has(chunk)) {
      return;
    }
    seen.add(chunk);
    chunk.css?.forEach((file) => styles.add(`${base}${file}`));
    chunk.imports?.forEach((key) => manifest[key] && visit(manifest[key]));
  };
  visit(entry);
  return { scripts: [`${base}${entry.file}`], styles: [...styles] };
}
