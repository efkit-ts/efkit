import { createToken } from "@efkit/core";
export abstract class Repository {
  abstract read(): string;
}

export class GatewayService {
  send(id: string): string {
    return `sent ${id}`;
  }
}

export const Threshold = createToken<number>("threshold");
