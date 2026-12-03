export abstract class Repository {
  abstract read(): string;
}

export class GatewayService {
  send(id: string): string {
    return `sent ${id}`;
  }
}
