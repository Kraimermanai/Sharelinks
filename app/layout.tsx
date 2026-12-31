import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { DisplayNameGate } from "./display-name-gate";
import { SiteHeader } from "./site-header";
import { ThemeSync } from "./theme-toggle";
import { THEME_BOOTSTRAP_SCRIPT } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ShareLinks",
  description: "Dela, tagga, rösta och kommentera länkar.",
};

export const viewport: Viewport = {
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="sv"
      data-theme="dark"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: THEME_BOOTSTRAP_SCRIPT,
          }}
        />
      </head>
      <body className="flex min-h-full min-w-0 flex-col overflow-x-hidden pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-0">
        <DisplayNameGate>
          <ThemeSync />
          <Suspense fallback={<div className="h-[var(--header-h)] border-b border-[var(--border)]" />}>
            <SiteHeader />
          </Suspense>
          {children}
        </DisplayNameGate>
      </body>
    </html>
  );
}
