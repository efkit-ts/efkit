export abstract class Command {
  abstract execute(): void | Promise<void>;
}
