import {
  Body,
  Button,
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

export interface ExistingAccountAlertEmailProps {
  loginUrl: string;
}

export function ExistingAccountAlertEmail({
  loginUrl,
}: ExistingAccountAlertEmailProps) {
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
          <Preview>Someone tried to sign up with your Kira email</Preview>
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

            <Heading
              as="h1"
              className="m-0 mb-3 font-bold text-2xl text-navy leading-tight"
            >
              You already have a Kira account
            </Heading>

            <Text className="m-0 mb-6 text-[#475569] text-sm leading-relaxed">
              Someone just tried to create a new Kira account using this email
              address. Your existing account is safe — sign in below to access
              your Kira account.
            </Text>

            <Button
              className="mb-6 box-border inline-block rounded-lg bg-navy px-5 py-3 font-semibold text-sm text-white no-underline"
              href={loginUrl}
            >
              Sign in to Kira
            </Button>

            <Hr className="my-5 border-0 border-[#E7E0D6] border-t border-solid" />

            <Text className="m-0 text-[#94A3B8] text-xs">
              If this was not you, no action is needed.
            </Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}

ExistingAccountAlertEmail.PreviewProps = {
  loginUrl: "https://accounts.kira.pics/login?mode=signin",
} satisfies ExistingAccountAlertEmailProps;
