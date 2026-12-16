import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listSourceFiles } from "./list-source-files.js";

/** A module whose first statement is the directive, after any comments. */
const directive = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*(["'])use server\1/;

/**
 * The files of a project that start with `"use server"`, as `/path/from/the/root`: the server's
 * own modules, found by what they say and not by what they are called or where they are.
 */
export function listActionFiles(root: string): string[] {
  return listSourceFiles(root, /./, { tests: true }).filter(
    (file) =>
      !/\.d\.[cm]?ts$/.test(file) &&
      directive.test(readFileSync(join(root, file), "utf8").slice(0, 2048)),
  );
}
