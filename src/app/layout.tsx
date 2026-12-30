import type { Metadata } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import { Providers } from "@/components/providers";
import { absoluteUrl, CLI_PACKAGE, SITE_NAME, siteOrigin } from "@/lib/site";
import "./globals.css";

const sans = localFont({
  src: "./fonts/inter.ttf",
  weight: "400 700",
  variable: "--font-sans",
  display: "swap",
});

const display = localFont({
  src: "./fonts/space-grotesk.ttf",
  weight: "500 700",
  variable: "--font-display",
  display: "swap",
});

const mono = localFont({
  src: "./fonts/jetbrains-mono.ttf",
  weight: "400 500",
  variable: "--font-mono",
  display: "swap",
});

const defaultDescription =
  "RepoShield scans GitHub repositories for PolinRider and npm supply-chain malware without cloning them. Install reposhield-cli to guard local npm run dev, start, and build.";

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin()),
  title: {
    default: `${SITE_NAME} — GitHub & npm supply-chain malware scanner`,
    template: `%s · ${SITE_NAME}`,
  },
  description: defaultDescription,
  applicationName: SITE_NAME,
  keywords: [
    SITE_NAME,
    CLI_PACKAGE,
    "polinrider",
    "polinrider malware scanner",
    "npm malware scanner",
    "supply-chain security",
    "github malware scan",
    "javascript malware detector",
  ],
  authors: [{ name: "imran-webstudio" }],
  creator: "imran-webstudio",
  alternates: { canonical: absoluteUrl("/") },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: absoluteUrl("/"),
    siteName: SITE_NAME,
    title: `${SITE_NAME} — GitHub & npm supply-chain malware scanner`,
    description: defaultDescription,
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} — GitHub & npm supply-chain malware scanner`,
    description: defaultDescription,
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${mono.variable} dark`} suppressHydrationWarning>
      <body className="min-h-screen bg-app font-sans text-bone antialiased" suppressHydrationWarning>
        <Script id="theme" strategy="beforeInteractive">
          {`(function(){try{var t=localStorage.getItem("reposhild-theme");var e=document.documentElement;if(t==="light"){e.classList.remove("dark");e.classList.add("light")}else{e.classList.add("dark");e.classList.remove("light")}}catch(err){}})()`}
        </Script>
        <Script id="clear-sw" strategy="afterInteractive">
          {`(function(){if(!("serviceWorker" in navigator))return;navigator.serviceWorker.getRegistrations().then(function(regs){regs.forEach(function(r){r.unregister()})}).catch(function(){})})()`}
        </Script>
        <div className="ambient" aria-hidden="true">
          <div className="ambient-blob ambient-blob-a" />
          <div className="ambient-blob ambient-blob-b" />
          <div className="ambient-blob ambient-blob-c" />
          <div className="ambient-grid" />
          <div className="ambient-noise" />
        </div>
        <div className="relative z-10">
          <Providers>{children}</Providers>
        </div>
      </body>
    </html>
  );
}
