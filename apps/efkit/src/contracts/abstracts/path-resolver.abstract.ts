/** Path operations of the runtime the application selected, so generated and scaffolded
 * files land where that runtime's path rules put them. */
export abstract class PathResolver {
  abstract resolve(...paths: readonly string[]): string;
  abstract join(...paths: readonly string[]): string;
  abstract relative(from: string, to: string): string;
  abstract dirname(path: string): string;
  abstract basename(path: string): string;
  abstract isAbsolute(path: string): boolean;
  abstract get sep(): string;
}
