import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

interface SendEmailInput {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  senderName?: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
}

function createTransporter() {
  if (!isSmtpConfigured()) {
    return null;
  }
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
  });
}

export async function verifySmtpConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  error?: string;
}> {
  if (!isSmtpConfigured()) {
    return { configured: false, connected: false, error: 'SMTP credentials not set in backend/.env' };
  }
  const transporter = createTransporter();
  if (!transporter) {
    return { configured: false, connected: false };
  }
  try {
    await transporter.verify();
    return { configured: true, connected: true };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      error: err instanceof Error ? err.message : 'SMTP verification failed',
    };
  }
}

export async function sendEmail({
  to,
  subject,
  text,
  html,
  senderName,
}: SendEmailInput): Promise<{ delivered: boolean; previewOnly: boolean }> {
  const transporter = createTransporter();
  const recipients = Array.isArray(to) ? to.join(', ') : to;

  if (!transporter) {
    console.info(`[SMTP Dev Preview] To: ${recipients} | Subject: ${subject}\n${text}`);
    return { delivered: false, previewOnly: true };
  }

  const fromHeader = senderName
    ? `${senderName} <${env.SMTP_USER}>`
    : env.SMTP_FROM;

  await transporter.sendMail({
    from: fromHeader,
    to: recipients,
    subject,
    text,
    html: html || `<p>${text.replace(/\n/g, '<br/>')}</p>`,
  });
  return { delivered: true, previewOnly: false };
}

export async function sendOtpEmail(to: string, formTitle: string, code: string): Promise<void> {
  await sendEmail({
    to,
    subject: `Your verification code for ${formTitle}`,
    text: `Your 6-digit access code is: ${code}\nIt expires in 10 minutes.`,
  });
}

export async function sendSubmissionConfirmationEmail(params: {
  to: string;
  formTitle: string;
  successMessage?: string;
  senderName?: string;
}): Promise<void> {
  await sendEmail({
    to: params.to,
    senderName: params.senderName,
    subject: `Confirmation: ${params.formTitle}`,
    text:
      params.successMessage ||
      `Thank you! Your response to "${params.formTitle}" has been recorded.`,
  });
}

export async function sendTeamNotificationEmail(params: {
  recipients: string[];
  formTitle: string;
  entryId: string;
  respondentEmail?: string | null;
  senderName?: string;
}): Promise<void> {
  if (params.recipients.length === 0) return;
  await sendEmail({
    to: params.recipients,
    senderName: params.senderName,
    subject: `New submission on ${params.formTitle}`,
    text: [
      `A new response was submitted to "${params.formTitle}".`,
      params.respondentEmail ? `Respondent: ${params.respondentEmail}` : 'Respondent: Anonymous',
      `Entry ID: ${params.entryId}`,
      `Review in workspace: ${env.CLIENT_URL}/entries`,
    ].join('\n'),
  });
}
