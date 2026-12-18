import nodemailer from "nodemailer";

export const BEGET_SENDER = "no-reply@taneevclimate.ru";
export const BEGET_HOST = "smtp.beget.com";
export const BEGET_PORT = 465;
export const MAIL_DISPLAY_NAME = "TANEEV.CLIMATE";

export function begetSmtpEnabled(): boolean {
  return process.env.BEGET_SMTP_ENABLED === "1";
}
export function begetSmtpConfigured(): boolean {
  return !!process.env.BEGET_SMTP_PASSWORD?.trim();
}
export function createBegetSmtpTransporter() {
  const pass = process.env.BEGET_SMTP_PASSWORD?.trim();
  if (!pass) throw new Error("Beget SMTP credential missing");
  return nodemailer.createTransport({
    host: BEGET_HOST,
    port: BEGET_PORT,
    secure: true,
    auth: { user: BEGET_SENDER, pass },
    tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}
