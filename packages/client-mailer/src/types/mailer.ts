import type { ClientCallContext } from "@efkit/client";
import type { Effect } from "effect";
import type {
  MailDefaults,
  SendMailOptions,
  SentMessageInfo,
  Transport,
  TransportConfig,
} from "nodemailer";

export interface MailContent {
  readonly subject: string;
  readonly body: string;
  readonly type?: "html" | "text";
}

export interface MailRecipients {
  readonly to: SendMailOptions["to"];
  readonly cc?: SendMailOptions["cc"];
  readonly bcc?: SendMailOptions["bcc"];
}

export interface MailRequest extends MailContent, MailRecipients {}

/**
 * What the transport reports for a sent message. Every bundled transport sets `envelope` and
 * `messageId`; the rest, such as the `accepted` and `rejected` recipients of SMTP, depends on
 * the transport.
 */
export type MailResult = SentMessageInfo;

export interface MailDraft {
  readonly send: (recipients: MailRecipients) => Effect.Effect<MailResult, unknown>;
}

export interface Mailer {
  readonly draft: (content: MailContent) => MailDraft;
}

export interface MailCallContext extends ClientCallContext<MailRequest, MailResult> {}

export interface MailClientOptions {
  /**
   * What `nodemailer.createTransport` takes: a bundled transport's options, a connection URL
   * or a transport plugin instance.
   */
  readonly transport: TransportConfig | Transport | string;
  /** Fields applied to every message, such as `from`. */
  readonly defaults?: MailDefaults;
}
