import { createTwoFilesPatch } from "diff";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { FileWriter } from "../../../contracts/abstracts/file-writer.abstract.js";

export class NodeFileWriter extends FileWriter {
  constructor() {
    super();
  }

  read(path: string) {
    return readFile(path, "utf8");
  }

  async exists(path: string) {
    try {
      await stat(path);
      return true;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return false;
      }
      throw error;
    }
  }

  list(path: string) {
    return readdir(path);
  }

  async create(path: string, content: string, force: boolean) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, { flag: force ? "w" : "wx" });
    console.log(`created ${path}`);
  }

  async patch(path: string, content: string) {
    const old = await this.read(path);
    if (old === content) {
      console.log(`unchanged ${path}`);
      return;
    }
    console.log(createTwoFilesPatch(path, path, old, content));
    await writeFile(path, content);
  }
}
