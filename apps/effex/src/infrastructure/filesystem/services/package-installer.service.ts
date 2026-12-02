import { spawn } from "node:child_process";
import { Installer } from "../../../contracts/abstracts/installer.abstract.js";

export class PackageInstaller extends Installer {
  constructor() {
    super();
  }

  install(manager: string, directory: string) {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(manager, ["install"], { cwd: directory, stdio: "inherit", shell: false });
      child.once("error", reject);
      child.once("exit", (code, signal) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`${manager} install failed (${signal ?? code})`));
        }
      });
    });
  }
}
