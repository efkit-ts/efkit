import { platform } from "./platform.js";

export const platformPath = (cwd?: string) =>
  cwd === undefined
    ? platform.path
    : {
        ...platform.path,
        resolve: (...paths: readonly string[]) => platform.path.resolve(cwd, ...paths),
      };
