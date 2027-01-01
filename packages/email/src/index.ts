import { render } from "react-email";
import { Resend } from "resend";
import { ExistingAccountAlertEmail } from "./templates/existing-account-alert";
import {
  EmailVerificationOtpEmail,
  type OtpEmailPurpose,
} from "./templates/verification-otp";

export const DEFAULT_KIRA_FROM_EMAIL = "Kira <noreply@updates.kira.pics>";

const OTP_SUBJECTS: Record<OtpEmailPurpose, string> = {
  "change-email": "Confirm your new Kira email",
  "email-verification": "Your Kira verification code",
  "forget-password": "Reset your Kira password",
  "sign-in": "Your Kira sign-in code",
};

function hashEmailKey(email: string): string {
  let hash = 0;
  for (const char of email.toLowerCase()) {
    hash = Math.imul(31, hash) + char.charCodeAt(0);
  }
  return Math.abs(hash).toString(36);
}

export interface EmailSenderConfig {
  apiKey: string;
  fromEmail?: string;
}

export interface EmailSender {
  sendExistingAccountAlert: (params: {
    email: string;
    loginUrl: string;
  }) => Promise<{ id: string }>;
  sendVerificationOtpEmail: (params: {
    email: string;
    otp: string;
    type: OtpEmailPurpose;
  }) => Promise<{ id: string }>;
}

export function createEmailSender(config: EmailSenderConfig): EmailSender {
  const resend = new Resend(config.apiKey);
  const from = config.fromEmail?.trim() || DEFAULT_KIRA_FROM_EMAIL;

  return {
    async sendExistingAccountAlert({ email, loginUrl }) {
      const element = ExistingAccountAlertEmail({ loginUrl });
      const [html, text] = await Promise.all([
        render(element),
        render(element, { plainText: true }),
      ]);

      const { data, error } = await resend.emails.send(
        {
          from,
          html,
          subject: "You already have a Kira account",
          text,
          to: [email],
        },
        {
          idempotencyKey: `existing-account/${hashEmailKey(email)}-${Math.floor(Date.now() / 60_000)}`,
        }
      );

      if (error || !data?.id) {
        throw new Error(
          `Resend existing-account email failed: ${error?.message ?? "unknown error"}`
        );
      }

      return { id: data.id };
    },

    async sendVerificationOtpEmail({ email, otp, type }) {
      const element = EmailVerificationOtpEmail({ otp, purpose: type });
      const [html, text] = await Promise.all([
        render(element),
        render(element, { plainText: true }),
      ]);

      const { data, error } = await resend.emails.send(
        {
          from,
          html,
          subject: `${OTP_SUBJECTS[type]}: ${otp}`,
          text,
          to: [email],
        },
        {
          idempotencyKey: `otp-${type}/${hashEmailKey(email)}-${otp}`,
        }
      );

      if (error || !data?.id) {
        throw new Error(
          `Resend OTP email failed: ${error?.message ?? "unknown error"}`
        );
      }

      return { id: data.id };
    },
  };
}
