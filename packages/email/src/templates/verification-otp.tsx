import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Preview,
  pixelBasedPreset,
  Section,
  Tailwind,
  Text,
} from "react-email";

export type OtpEmailPurpose =
  | "change-email"
  | "email-verification"
  | "forget-password"
  | "sign-in";

export interface EmailVerificationOtpEmailProps {
  otp: string;
  purpose?: OtpEmailPurpose;
}

const COPY_BY_PURPOSE: Record<
  OtpEmailPurpose,
  {
    badge: string;
    heading: string;
    intro: string;
    preview: string;
  }
> = {
  "change-email": {
    badge: "Change email",
    heading: "Confirm your new email",
    intro:
      "Enter this 6-digit code in Kira to confirm updating your account email address.",
    preview: "Confirm your new Kira email",
  },
  "email-verification": {
    badge: "Verify your email",
    heading: "Confirm your Kira email",
    intro:
      "Enter this 6-digit code in Kira to verify your email address and finish activating your account.",
    preview: "Your Kira verification code",
  },
  "forget-password": {
    badge: "Password reset",
    heading: "Reset your Kira password",
    intro:
      "Use this 6-digit code to reset your Kira account password. If you did not request a reset, you can ignore this email.",
    preview: "Your Kira password reset code",
  },
  "sign-in": {
    badge: "Sign-in code",
    heading: "Sign in to Kira",
    intro:
      "Enter this 6-digit one-time code to continue signing in to your Kira account.",
    preview: "Your Kira sign-in code",
  },
};

export function EmailVerificationOtpEmail({
  otp,
  purpose = "email-verification",
}: EmailVerificationOtpEmailProps) {
  const copy = COPY_BY_PURPOSE[purpose];

  return (
    <Html dir="ltr" lang="en">
      <Tailwind
        config={{
          presets: [pixelBasedPreset],
          theme: {
            extend: {
              colors: {
                coral: "#E86F51",
                cream: "#FAF7F2",
                navy: "#172554",
              },
            },
          },
        }}
      >
        <Head />
        <Body className="m-0 bg-cream px-4 py-8 font-sans">
          <Preview>
            {copy.preview}: {otp}
          </Preview>
          <Container className="mx-auto max-w-lg rounded-2xl border border-[#E7E0D6] border-solid bg-white p-8">
            <Section className="mb-6">
              <Img
                alt="Kira logo"
                className="rounded-xl"
                height={44}
                src="https://portfolio.kira.pics/icon.png"
                width={44}
              />
            </Section>

            <Text className="m-0 mb-4 inline-block rounded-full bg-[#FFF1EC] px-3 py-1 font-bold text-coral text-xs uppercase tracking-wider">
              {copy.badge}
            </Text>

            <Heading
              as="h1"
              className="m-0 mb-3 font-bold text-2xl text-navy leading-tight"
            >
              {copy.heading}
            </Heading>

            <Text className="m-0 mb-6 text-[#475569] text-sm leading-relaxed">
              {copy.intro}
            </Text>

            <Section className="mb-6 rounded-xl border border-[#E7E0D6] border-solid bg-cream px-4 py-5 text-center">
              <Text className="m-0 font-bold font-mono text-3xl text-navy tracking-[8px]">
                {otp}
              </Text>
            </Section>

            <Text className="m-0 mb-6 text-[#64748B] text-xs leading-relaxed">
              This code expires in 10 minutes. Never share this code with anyone
              — Kira will never ask for it over chat or social media.
            </Text>

            <Hr className="my-5 border-0 border-[#E7E0D6] border-t border-solid" />

            <Text className="m-0 text-[#94A3B8] text-xs">
              Sent by Kira · accounts.kira.pics
            </Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}

EmailVerificationOtpEmail.PreviewProps = {
  otp: "482915",
  purpose: "email-verification",
} satisfies EmailVerificationOtpEmailProps;
