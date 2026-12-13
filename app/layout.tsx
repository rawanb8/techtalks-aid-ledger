import type { Metadata } from "next";
import { Caveat, Fraunces, Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { Suspense, type ReactNode } from "react";

import { LoadingState } from "@/src/components/ui/LoadingState";
import { SITE } from "@/src/config/site";

import "./globals.css";

/** Body and interface text. */
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  display: "swap",
});

/** Serif for page titles and the logo (team prototype). */
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], display: "swap" });

/** Handwritten accent for section labels and short notes. */
const caveat = Caveat({
  variable: "--font-caveat",
  subsets: ["latin"],
  weight: ["500", "700"],
  display: "swap",
});

/** Codes such as QR references (AL-BEI-1014-3K). */
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: SITE.name,
    template: `%s | ${SITE.name}`,
  },
  description: SITE.description,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const fonts = [jakarta.variable, fraunces.variable, caveat.variable, geistMono.variable].join(
    " ",
  );
  return (
    // data-theme switches the semantic color tokens (see src/styles/tokens.css).
    <html lang="en" data-theme="light" className={`${fonts} h-full`}>
      <body className="flex min-h-full flex-col bg-canvas text-ink">
        <Suspense fallback={<LoadingState layout="page" />}>{children}</Suspense>
      </body>
    </html>
  );
}
