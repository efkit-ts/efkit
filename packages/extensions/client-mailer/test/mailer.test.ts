import type { ModuleContext } from "@efkit/core";
import type { Transport } from "nodemailer";
import { createApplication } from "@efkit/app";
import { ClientLifecycle, UseClient } from "@efkit/client";
import { Module, UseLayer, createToken, serviceKey } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { Effect } from "effect";
import nodemailer from "nodemailer";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MailCallContext, Mailer, MailResult } from "../src/index.js";
import { mailClient } from "../src/index.js";

const Mail = createToken<Mailer>("mail");
const OtherMail = createToken<Mailer>("other-mail");
const recipients = { to: ["to@example.test"], cc: "cc@example.test", bcc: "bcc@example.test" };

function transport() {
  const sendMail = vi.fn().mockResolvedValue({
    accepted: ["to@example.test", "cc@example.test"],
    rejected: ["bcc@example.test"],
  });
  const close = vi.fn();
  const create = vi
    .spyOn(nodemailer, "createTransport")
    .mockReturnValue({ sendMail, close } as unknown as ReturnType<
      typeof nodemailer.createTransport
    >);
  return { sendMail, close, create };
}

afterEach(() => vi.restoreAllMocks());

describe("Mail client", () => {
  it("shares one transporter per adapter, sends HTML and text, and closes it", async () => {
    const { sendMail, close, create } = transport();
    const Settings = createToken<{ host: string }>("smtp-settings");
    const adapter = mailClient(function* () {
      return {
        transport: { ...(yield* serviceKey(Settings)), pool: true },
        defaults: { from: "sender@example.test" },
      };
    });
    @Module()
    @UseLayer(Settings, { host: "smtp.example.test" })
    @UseClient({ token: Mail, adapter })
    @UseClient({ token: OtherMail, adapter: adapter.token })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          expect(module.get(Mail)).toBe(module.get(OtherMail));
          expect(
            yield* module.get(Mail).draft({ subject: "HTML", body: "<b>Hi</b>" }).send(recipients),
          ).toEqual({
            accepted: ["to@example.test", "cc@example.test"],
            rejected: ["bcc@example.test"],
          });
          yield* module
            .get(OtherMail)
            .draft({ subject: "Text", body: "Hi", type: "text" })
            .send(recipients);
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(create).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith(
      { host: "smtp.example.test", pool: true },
      { from: "sender@example.test" },
    );
    expect(sendMail.mock.calls).toEqual([
      [{ ...recipients, subject: "HTML", html: "<b>Hi</b>", signal: expect.any(AbortSignal) }],
      [{ ...recipients, subject: "Text", text: "Hi", signal: expect.any(AbortSignal) }],
    ]);
    expect(close).toHaveBeenCalledOnce();
  });

  it("propagates the original send failure", async () => {
    const { sendMail, close } = transport();
    const failure = new Error("SMTP failed");
    sendMail.mockRejectedValueOnce(failure);
    @Module()
    @UseClient({ token: Mail, adapter: mailClient({ transport: { host: "smtp.example.test" } }) })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          const error = yield* Effect.flip(
            module.get(Mail).draft({ subject: "Hi", body: "Hi" }).send(recipients),
          );
          expect(error).toBe(failure);
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(close).toHaveBeenCalledOnce();
  });

  it("runs outbound middleware and sends the rewritten message", async () => {
    const { sendMail } = transport();
    @Middleware()
    class Stamp {
      @OnStage(ClientLifecycle, "envelope")
      envelope(context: MailCallContext) {
        context.request = { ...context.request, subject: "Stamped", cc: "audit@example.test" };
      }
    }
    @Module()
    @UseClient({
      token: Mail,
      adapter: mailClient({ transport: { host: "smtp.example.test" } }),
      middleware: [Stamp],
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return module.get(Mail).draft({ subject: "Original", body: "Body" }).send(recipients);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(sendMail).toHaveBeenCalledWith({
      ...recipients,
      cc: "audit@example.test",
      subject: "Stamped",
      html: "Body",
      signal: expect.any(AbortSignal),
    });
  });

  it("does not send if application rendering fails before the draft is sent", async () => {
    const { sendMail, close } = transport();
    const failure = new Error("render failed");
    @Module()
    @UseClient({ token: Mail, adapter: mailClient({ transport: { host: "smtp.example.test" } }) })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          const body = yield* Effect.fail(failure);
          return yield* module.get(Mail).draft({ subject: "Hi", body }).send(recipients);
        });
      }
    }
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("render failed");
    expect(sendMail).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it("closes the transporter on startup rollback", async () => {
    const { close, create } = transport();
    @Module()
    @UseClient({
      token: Mail,
      adapter: mailClient({ transport: { host: "smtp.example.test", pool: true } }),
    })
    class Root {
      onStartupStart(module: ModuleContext) {
        module.get(Mail);
        throw new Error("startup failed");
      }
    }
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("startup failed");
    expect(create).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("sends through a bundled non-SMTP transport and returns its whole result", async () => {
    @Module()
    @UseClient({
      token: Mail,
      adapter: mailClient({
        transport: { jsonTransport: true },
        defaults: { from: "sender@example.test" },
      }),
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          const result: MailResult = yield* module
            .get(Mail)
            .draft({ subject: "Hi", body: "hello" })
            .send({ to: "to@example.test" });
          expect(result).toEqual({
            envelope: { from: "sender@example.test", to: ["to@example.test"] },
            messageId: expect.stringMatching(/^<.+>$/),
            message: expect.stringContaining('"subject":"Hi"'),
          });
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("sends through a transport plugin instance, returns its result and closes it", async () => {
    const info = {
      envelope: { from: "sender@example.test", to: ["to@example.test"] },
      messageId: "<id@example.test>",
      response: "queued",
    };
    const send = vi.fn<Transport["send"]>((_mail, callback) => callback(null, info));
    const close = vi.fn();
    @Module()
    @UseClient({
      token: Mail,
      adapter: mailClient({ transport: { name: "memory", version: "1", send, close } }),
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          expect(
            yield* module.get(Mail).draft({ subject: "Hi", body: "hello" }).send(recipients),
          ).toBe(info);
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]?.[0].data).toMatchObject({
      ...recipients,
      subject: "Hi",
      html: "hello",
    });
    expect(close).toHaveBeenCalledOnce();
  });
});
