import type { Metadata, Viewport } from "next";
import { DynaPuff } from "next/font/google";
import { Providers } from "@/components/providers";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

const dynaPuff = DynaPuff({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-dynapuff",
  weight: ["600", "700"],
});

export const metadata: Metadata = {
  description: "Sign in to Kira apps with one account.",
  robots: {
    follow: false,
    index: false,
  },
  title: "Kira Accounts",
};

export const viewport: Viewport = {
  initialScale: 1,
  width: "device-width",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html className={dynaPuff.variable} lang="en" suppressHydrationWarning>
      <body>
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        <Providers>
          <SiteHeader />
          <div id="main-content">{children}</div>
        </Providers>
      </body>
    </html>
  );
}
