import nodemailer from 'nodemailer';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import sgMail from '@sendgrid/mail';

export type EmailProvider = 'smtp' | 'ses' | 'sendgrid';

export interface MailPayload {
  to: string;
  from?: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
  idempotencyKey?: string;
}

const EMAIL_PROVIDER = (process.env.EMAIL_PROVIDER || 'smtp').toLowerCase() as EmailProvider;
const EMAIL_FROM = process.env.EMAIL_FROM || 'no-reply@example.com';

// SMTP transport (default)
function smtpTransport() {
  const host = process.env.SMTP_HOST || 'localhost';
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = (process.env.SMTP_SECURE || 'false').toLowerCase() === 'true';
  const user = process.env.SMTP_USER || undefined;
  const pass = process.env.SMTP_PASS || undefined;
  return nodemailer.createTransport({ host, port, secure, auth: user && pass ? { user, pass } : undefined });
}

// SES client
const ses = new SESClient({ region: process.env.AWS_REGION || 'us-east-1' });

// SendGrid init
if (process.env.SENDGRID_API_KEY) {
  sgMail.setApiKey(process.env.SENDGRID_API_KEY);
}

export async function sendMail(payload: MailPayload): Promise<void> {
  const from = payload.from || EMAIL_FROM;
  if (EMAIL_PROVIDER === 'smtp') {
    const transporter = smtpTransport();
    await transporter.sendMail({
      from,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      attachments: payload.attachments,
      headers: payload.idempotencyKey ? { 'X-Idempotency-Key': payload.idempotencyKey } : undefined,
    });
    return;
  }

  if (EMAIL_PROVIDER === 'ses') {
    const cmd = new SendEmailCommand({
      Destination: { ToAddresses: [payload.to] },
      Source: from,
      Message: {
        Subject: { Data: payload.subject },
        Body: {
          Html: { Data: payload.html },
          Text: payload.text ? { Data: payload.text } : undefined,
        },
      },
    });
    await ses.send(cmd);
    return;
  }

  if (EMAIL_PROVIDER === 'sendgrid') {
    await sgMail.send({
      to: payload.to,
      from,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      attachments: payload.attachments?.map(a => ({
        filename: a.filename,
        content: a.content.toString('base64'),
        type: a.contentType,
        disposition: 'attachment',
      })),
      headers: payload.idempotencyKey ? { 'X-Idempotency-Key': payload.idempotencyKey } : undefined,
    } as any);
    return;
  }

  throw new Error(`Unsupported EMAIL_PROVIDER: ${EMAIL_PROVIDER}`);
}
