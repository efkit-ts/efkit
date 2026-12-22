import * as Core from "@efkit/core";
import { createToken, serviceKey, serviceKey as resolve } from "@efkit/core";
import { Effect } from "effect";
import { lookup } from "./service-reexport.js";
import * as Tokens from "./service-tokens.js";
import { GatewayService, Repository, Threshold } from "./service-tokens.js";

/** A variable holding a class is not a class token. */
const aliased = GatewayService;

/** No Efkit usage: the compiler emits no service fact. */
export class Plain {
  read(repository: Repository): string {
    return repository.read();
  }
}

export class PaymentService {
  *charge(id: string) {
    const gateway = yield* serviceKey(GatewayService);
    yield* serviceKey(GatewayService);
    yield* resolve(Repository);
    yield* Core.serviceKey(GatewayService);
    yield* lookup(Tokens.Repository);
    return gateway.send(id);
  }

  static create() {
    return serviceKey(GatewayService);
  }
}

export class OrderService {
  *place(id: string) {
    const gateway = yield* serviceKey(GatewayService);
    const read = () => serviceKey(Repository);
    function nested() {
      return serviceKey(GatewayService);
    }
    const program = Effect.gen(function* () {
      return (yield* serviceKey(GatewayService)).send(id);
    });
    return [gateway, read(), nested(), program];
  }

  audit(read: () => unknown = () => serviceKey(GatewayService)) {
    return read();
  }

  readonly lookup = () => serviceKey(GatewayService);
}

export class Shadowed {
  handle() {
    function serviceKey(token: unknown): unknown {
      return token;
    }
    return serviceKey(GatewayService);
  }
}

export class Outer {
  run() {
    class Inner {
      *read() {
        return (yield* serviceKey(Repository)).read();
      }
    }
    const expression = class {
      *read() {
        return (yield* serviceKey(GatewayService)).send("expression");
      }
    };
    return [new Inner().read(), new expression().read()];
  }
}

/** A variable that holds a class is not a class token. */
export class AliasedToken {
  *read() {
    return yield* serviceKey(aliased);
  }
}

/** A class declared in a method cannot be referenced from the class's compiled fact. */
export class LocalToken {
  *read() {
    class LocalService {} // NOSONAR: empty class is a token
    return yield* serviceKey(LocalService);
  }
}

/** A symbol token declared at module level is read like a class token. */
const Limit = createToken<number>("limit");

export class SymbolToken {
  *read() {
    return yield* serviceKey(Limit);
  }
}

/** An imported symbol token, directly and through a namespace import. */
export class ImportedToken {
  *read() {
    return (yield* serviceKey(Threshold)) + (yield* serviceKey(Tokens.Threshold));
  }
}

/** `GatewayService` is a module-level class, but here the parameter shadows it. */
export function nest(GatewayService: typeof Repository) {
  class Nested {
    *read() {
      return yield* serviceKey(GatewayService);
    }
  }
  return Nested;
}

export function helper(): unknown {
  return serviceKey(GatewayService);
}
