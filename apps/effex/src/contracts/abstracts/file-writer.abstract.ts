export abstract class FileWriter {
  abstract read(path: string): Promise<string>;
  abstract exists(path: string): Promise<boolean>;
  abstract list(path: string): Promise<readonly string[]>;
  abstract create(path: string, content: string, force: boolean): Promise<void>;
  abstract patch(path: string, content: string): Promise<void>;
}
