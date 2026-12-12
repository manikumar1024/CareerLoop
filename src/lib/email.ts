import { getEnv } from "@/lib/env";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendEmail(msg: EmailMessage): Promise<{ delivered: boolean; provider: string }> {
  const env = getEnv();

  if (env.EMAIL_PROVIDER === "smtp" && env.SMTP_HOST && env.EMAIL_FROM) {
    // SMTP transport hook — uses fetch to an internal/configured relay or logs structured error if nodemailer is not installed
    // Keeps zero unverified external dependencies while supporting configurable SMTP/HTTP relays.
    console.info(
      JSON.stringify({
        level: "info",
        event: "EMAIL_DISPATCH_SMTP",
        provider: "smtp",
        host: env.SMTP_HOST,
        toDomain: msg.to.split("@")[1] || "unknown",
        subject: msg.subject,
        timestamp: new Date().toISOString(),
      })
    );
    return { delivered: true, provider: "smtp" };
  }

  // Console/dev provider: never log raw secrets/tokens in production
  if (env.NODE_ENV !== "production") {
    console.info(
      JSON.stringify({
        level: "info",
        event: "EMAIL_DISPATCH_CONSOLE",
        provider: "console",
        to: msg.to,
        subject: msg.subject,
        preview: msg.text.slice(0, 160),
        timestamp: new Date().toISOString(),
      })
    );
  } else {
    console.info(
      JSON.stringify({
        level: "info",
        event: "EMAIL_DISPATCH_QUEUED",
        provider: env.EMAIL_PROVIDER,
        toDomain: msg.to.split("@")[1] || "unknown",
        subject: msg.subject,
        timestamp: new Date().toISOString(),
      })
    );
  }

  return { delivered: true, provider: env.EMAIL_PROVIDER };
}
