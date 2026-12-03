import { Effect } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { Installer } from "../../../contracts/abstracts/installer.abstract.js";
import { InstallFailed } from "../errors/install-failed.errors.js";

export class PackageInstaller extends Installer {
  constructor() {
    super();
  }

  install(manager: string, directory: string) {
    return Effect.scoped(
      Effect.gen(function* () {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        const handle = yield* spawner.spawn(
          ChildProcess.make(manager, ["install"], {
            cwd: directory,
            stdin: "inherit",
            stdout: "inherit",
            stderr: "inherit",
            detached: false,
          }),
        );
        const status = yield* handle.exitStatus;
        if (status._tag === "Exited" && status.code === 0) {
          return;
        }
        return yield* Effect.fail(
          new InstallFailed({ command: `${manager} install`, reason: status }),
        );
      }),
    );
  }
}
