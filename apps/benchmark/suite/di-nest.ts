import { Scope, Module } from "@nestjs/common";
import { ContextIdFactory, ModuleRef, NestFactory } from "@nestjs/core";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Application, Cell, DiWork } from "./workload.js";

/**
 * DI-only Nest fixture (plan item 1.0): a real Nest application context (no
 * HTTP, no controllers, no interceptors) whose operation creates a context id,
 * resolves the N singletons through `ModuleRef.get` and the M REQUEST-scoped
 * providers through `ModuleRef.resolve(token, contextId)`, then disposes the
 * operation scope. Scoped instances are audited for per-operation isolation;
 * the operation's disposable stack closes before delivery completes.
 */
export async function startNestDI(cell: Cell, work: DiWork): Promise<Application> {
  @Module({
    providers: [
      ...work.providers.map(({ token, value }) => ({ provide: token, useValue: value })),
      ...work.scopedTokens.map((token) => ({
        provide: token,
        scope: Scope.REQUEST,
        useFactory: () => Object.freeze({ scoped: token.description }),
      })),
    ],
  })
  class Root {}
  const app = await NestFactory.createApplicationContext(Root, { logger: false });
  const close = () => app.close();
  try {
    const modules = app.select(Root).get(ModuleRef, { strict: true });
    return {
      close,
      deliver: (_record) => {
        const id = randomUUID();
        const contextId = ContextIdFactory.create();
        const resources = new DisposableStack();
        return (async () => {
          try {
            for (const { token, value } of work.providers) {
              work.check(modules.get(token), value);
            }
            for (const token of work.scopedTokens) {
              const instance = await modules.resolve(token, contextId);
              work.scoped(id, token, instance);
              if (work.verifying) {
                const again = await modules.resolve(token, contextId);
                assert.equal(again, instance, "REQUEST scope lost instance identity");
              }
            }
            if (work.contextAudit.active) {
              resources.defer(() => work.contextAudit.release(id));
              await work.contextAudit.arrive(id, contextId as object);
            }
            if (work.verifying) {
              work.count();
            }
            return undefined;
          } finally {
            resources.dispose();
          }
        })();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
