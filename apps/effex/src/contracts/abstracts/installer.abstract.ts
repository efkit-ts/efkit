export abstract class Installer {
  abstract install(manager: string, directory: string): Promise<void>;
}
