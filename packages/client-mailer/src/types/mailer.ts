import type { ClientCallContext } from "@efkit/client";
import type { Effect } from "effect";
import type { SendMailOptions } from "nodemailer";
import type SMTPPool from "nodemailer/lib/smtp-pool";
import type SMTPTransport from "nodemailer/lib/smtp-transport";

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

export interface MailResult {
  readonly accepted: SMTPTransport.SentMessageInfo["accepted"];
  readonly rejected: SMTPTransport.SentMessageInfo["rejected"];
}

export interface MailDraft {
  readonly send: (recipients: MailRecipients) => Effect.Effect<MailResult, unknown>;
}

export interface Mailer {
  readonly draft: (content: MailContent) => MailDraft;
}

export interface MailCallContext extends ClientCallContext<MailRequest, MailResult> {}

export interface SmtpMailerOptions {
  readonly transport: SMTPTransport.Options | SMTPPool.Options | string;
  readonly defaults?: { readonly from?: SendMailOptions["from"] };
}
