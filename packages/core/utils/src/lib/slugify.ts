import { deburr } from "es-toolkit/string/deburr";

export function slugify(text: string, separator = "-"): string {
  const words = deburr(text.normalize("NFKD"))
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, " ")
    .trim();
  return words ? words.split(/\s+/).join(separator) : "";
}
