import { getEnv } from "@/lib/env";
import { logEvent } from "@/lib/logger";
import net from "net";
import tls from "tls";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailResult {
  delivered: boolean;
  provider: string;
  messageId?: string;
  error?: string;
}

/**
 * Send an email via the configured transport.
 *
 * EMAIL_PROVIDER=smtp    — requires SMTP_HOST, EMAIL_FROM; optionally SMTP_PORT, SMTP_USER, SMTP_PASS
 * EMAIL_PROVIDER=resend  — requires RESEND_API_KEY, EMAIL_FROM
 * EMAIL_PROVIDER=console — development only; never claims delivery in production
 *
 * Never returns delivered:true when no message was actually accepted by a provider.
 */
export async function sendEmail(msg: EmailMessage): Promise<EmailResult> {
  const env = getEnv();
  const toDomain = msg.to.split("@")[1] || "unknown";

  // ── SMTP transport ──────────────────────────────────────────────────────
  if (env.EMAIL_PROVIDER === "smtp") {
    if (!env.SMTP_HOST || !env.EMAIL_FROM) {
      const errMsg = "SMTP provider selected but SMTP_HOST or EMAIL_FROM is not configured.";
      logEvent("error", "EMAIL_MISCONFIGURED", { provider: "smtp" });
      return { delivered: false, provider: "smtp", error: errMsg };
    }

    try {
      const messageId = await sendSmtpMessage({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT || 587,
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
        from: env.EMAIL_FROM,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      });

      logEvent("info", "EMAIL_DELIVERED_SMTP", {
        provider: "smtp",
        host: env.SMTP_HOST,
        toDomain,
        subject: msg.subject,
        messageId: messageId || null,
      });

      return { delivered: true, provider: "smtp", messageId: messageId || undefined };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logEvent("error", "EMAIL_DELIVERY_FAILED_SMTP", {
        provider: "smtp",
        host: env.SMTP_HOST,
        toDomain,
        subject: msg.subject,
        errorType: err instanceof Error ? err.constructor.name : "unknown",
      });
      return {
        delivered: false,
        provider: "smtp",
        error: `SMTP delivery failed: ${message.slice(0, 200)}`,
      };
    }
  }

  // ── Resend transactional email (HTTP API) ───────────────────────────────
  if (env.EMAIL_PROVIDER === "resend") {
    const resendKey = process.env.RESEND_API_KEY;
    if (!resendKey || !env.EMAIL_FROM) {
      const errMsg =
        "Resend provider selected but RESEND_API_KEY or EMAIL_FROM is not configured.";
      logEvent("error", "EMAIL_MISCONFIGURED", { provider: "resend" });
      return { delivered: false, provider: "resend", error: errMsg };
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10_000);

      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [msg.to],
          subject: msg.subject,
          text: msg.text,
          ...(msg.html ? { html: msg.html } : {}),
        }),
      }).finally(() => clearTimeout(timeoutId));

      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        logEvent("error", "EMAIL_DELIVERY_FAILED_RESEND", {
          provider: "resend",
          toDomain,
          subject: msg.subject,
          statusCode: response.status,
        });
        return {
          delivered: false,
          provider: "resend",
          error: `Resend API returned ${response.status}: ${bodyText.slice(0, 200)}`,
        };
      }

      const data = (await response.json().catch(() => ({}))) as { id?: string };
      logEvent("info", "EMAIL_DELIVERED_RESEND", {
        provider: "resend",
        toDomain,
        subject: msg.subject,
        messageId: data?.id || null,
      });
      return { delivered: true, provider: "resend", messageId: data?.id };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logEvent("error", "EMAIL_DELIVERY_FAILED_RESEND", {
        provider: "resend",
        toDomain,
        subject: msg.subject,
        errorType: err instanceof Error ? err.constructor.name : "unknown",
      });
      return {
        delivered: false,
        provider: "resend",
        error: `Resend delivery failed: ${message.slice(0, 200)}`,
      };
    }
  }

  // ── Console/dev provider ─────────────────────────────────────────────────
  if (env.NODE_ENV !== "production") {
    logEvent("info", "EMAIL_DISPATCH_CONSOLE", {
      provider: "console",
      to: msg.to,
      subject: msg.subject,
      preview: msg.text.slice(0, 320),
    });
    return { delivered: true, provider: "console" };
  }

  // Production with EMAIL_PROVIDER=console — misconfiguration; never claim delivery.
  logEvent("warn", "EMAIL_CONSOLE_IN_PRODUCTION", {
    provider: "console",
    toDomain,
    subject: msg.subject,
  });
  return {
    delivered: false,
    provider: "console",
    error:
      "EMAIL_PROVIDER is 'console' in production. Configure smtp or resend to deliver real emails.",
  };
}

// ── Native SMTP client (no external deps) ─────────────────────────────────────
// Implements a minimal SMTP/ESMTP handshake with optional STARTTLS + AUTH LOGIN.
// Sufficient for standard port 587 (STARTTLS) and 465 (SMTPS) delivery.

interface SmtpOptions {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}

function buildMimeMessage(opts: SmtpOptions): string {
  const boundary = `--boundary_${Date.now().toString(36)}`;
  const date = new Date().toUTCString();
  const msgId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@careerloop>`;

  if (opts.html) {
    return [
      `From: ${opts.from}`,
      `To: ${opts.to}`,
      `Subject: ${opts.subject}`,
      `Date: ${date}`,
      `Message-ID: ${msgId}`,
      `MIME-Version: 1.0`,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      ``,
      `--${boundary}`,
      `Content-Type: text/plain; charset=UTF-8`,
      `Content-Transfer-Encoding: 7bit`,
      ``,
      opts.text,
      ``,
      `--${boundary}`,
      `Content-Type: text/html; charset=UTF-8`,
      `Content-Transfer-Encoding: 7bit`,
      ``,
      opts.html,
      ``,
      `--${boundary}--`,
    ].join("\r\n");
  }

  return [
    `From: ${opts.from}`,
    `To: ${opts.to}`,
    `Subject: ${opts.subject}`,
    `Date: ${date}`,
    `Message-ID: ${msgId}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset=UTF-8`,
    `Content-Transfer-Encoding: 7bit`,
    ``,
    opts.text,
  ].join("\r\n");
}

async function sendSmtpMessage(opts: SmtpOptions): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const useImplicitTLS = opts.port === 465;
    const timeout = 15_000;
    let messageId: string | null = null;

    const lines: string[] = [];
    const mimeBody = buildMimeMessage(opts);

    const writeLine = (socket: net.Socket | tls.TLSSocket, line: string) => {
      socket.write(line + "\r\n");
    };

    const handleLines = (
      socket: net.Socket | tls.TLSSocket,
      data: Buffer,
      state: { phase: string; upgrading?: boolean }
    ) => {
      const incoming = data.toString();
      lines.push(incoming);
      const code = incoming.substring(0, 3);
      const isMultiline = incoming[3] === "-";

      if (isMultiline) return; // wait for final line

      switch (state.phase) {
        case "greeting":
          if (code !== "220") { reject(new Error(`SMTP greeting failed: ${incoming.trim()}`)); return; }
          writeLine(socket, `EHLO careerloop`);
          state.phase = "ehlo";
          break;
        case "ehlo":
          if (code === "250") {
            if (!useImplicitTLS && opts.user && opts.pass) {
              writeLine(socket, "STARTTLS");
              state.phase = "starttls";
            } else if (opts.user && opts.pass) {
              writeLine(socket, `AUTH LOGIN`);
              state.phase = "auth_login";
            } else {
              writeLine(socket, `MAIL FROM:<${opts.from}>`);
              state.phase = "mail_from";
            }
          } else { reject(new Error(`EHLO failed: ${incoming.trim()}`)); }
          break;
        case "starttls":
          if (code === "220") {
            state.upgrading = true;
            const tlsSocket = tls.connect({ socket: socket as net.Socket, servername: opts.host }, () => {
              state.upgrading = false;
              state.phase = "ehlo_after_tls";
              writeLine(tlsSocket, `EHLO careerloop`);
              tlsSocket.on("data", (d: Buffer) => handleLines(tlsSocket, d, state));
            });
            tlsSocket.on("error", reject);
            socket.removeAllListeners("data");
          } else { reject(new Error(`STARTTLS failed: ${incoming.trim()}`)); }
          break;
        case "ehlo_after_tls":
          if (code === "250") {
            if (opts.user && opts.pass) {
              writeLine(socket, `AUTH LOGIN`);
              state.phase = "auth_login";
            } else {
              writeLine(socket, `MAIL FROM:<${opts.from}>`);
              state.phase = "mail_from";
            }
          } else { reject(new Error(`EHLO after TLS failed: ${incoming.trim()}`)); }
          break;
        case "auth_login":
          if (code === "334") {
            writeLine(socket, Buffer.from(opts.user!).toString("base64"));
            state.phase = "auth_user";
          } else { reject(new Error(`AUTH LOGIN failed: ${incoming.trim()}`)); }
          break;
        case "auth_user":
          if (code === "334") {
            writeLine(socket, Buffer.from(opts.pass!).toString("base64"));
            state.phase = "auth_pass";
          } else { reject(new Error(`AUTH user failed: ${incoming.trim()}`)); }
          break;
        case "auth_pass":
          if (code === "235") {
            writeLine(socket, `MAIL FROM:<${opts.from}>`);
            state.phase = "mail_from";
          } else { reject(new Error(`AUTH failed: ${incoming.trim()}`)); }
          break;
        case "mail_from":
          if (code === "250") {
            writeLine(socket, `RCPT TO:<${opts.to}>`);
            state.phase = "rcpt_to";
          } else { reject(new Error(`MAIL FROM rejected: ${incoming.trim()}`)); }
          break;
        case "rcpt_to":
          if (code === "250") {
            writeLine(socket, `DATA`);
            state.phase = "data";
          } else { reject(new Error(`RCPT TO rejected: ${incoming.trim()}`)); }
          break;
        case "data":
          if (code === "354") {
            socket.write(mimeBody + "\r\n.\r\n");
            state.phase = "data_body";
          } else { reject(new Error(`DATA command rejected: ${incoming.trim()}`)); }
          break;
        case "data_body":
          if (code === "250") {
            const match = incoming.match(/<([^>]+)>/);
            messageId = match ? match[1] : null;
            writeLine(socket, `QUIT`);
            state.phase = "quit";
          } else { reject(new Error(`Message rejected by server: ${incoming.trim()}`)); }
          break;
        case "quit":
          socket.destroy();
          resolve(messageId);
          break;
      }
    };

    const connectFn = useImplicitTLS
      ? () => {
          const sock = tls.connect({ host: opts.host, port: opts.port, servername: opts.host });
          sock.setTimeout(timeout, () => { sock.destroy(); reject(new Error("SMTP connection timed out")); });
          sock.on("error", reject);
          const state = { phase: "greeting" };
          sock.on("data", (d: Buffer) => handleLines(sock, d, state));
        }
      : () => {
          const sock = net.connect({ host: opts.host, port: opts.port });
          sock.setTimeout(timeout, () => { sock.destroy(); reject(new Error("SMTP connection timed out")); });
          sock.on("error", reject);
          const state = { phase: "greeting" };
          sock.on("data", (d: Buffer) => handleLines(sock, d, state));
        };

    connectFn();
  });
}
