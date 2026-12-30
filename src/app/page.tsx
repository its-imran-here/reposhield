import type { Metadata } from "next";
import { Dashboard } from "@/components/dashboard";
import { absoluteUrl, CLI_PACKAGE, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `${SITE_NAME} — Scan GitHub repos for PolinRider & npm malware`,
  description:
    "Sign in with GitHub to scan repositories for PolinRider supply-chain malware without cloning. Pair with the reposhield-cli npm package for local predev protection.",
  alternates: { canonical: absoluteUrl("/") },
  openGraph: {
    title: `${SITE_NAME} — Scan GitHub repos for PolinRider & npm malware`,
    description: `Web scanner for GitHub malware plus the ${CLI_PACKAGE} npm CLI for local npm run protection.`,
    url: absoluteUrl("/"),
  },
};

export default function HomePage() {
  return (
    <>
      <noscript>
        <main className="mx-auto max-w-3xl px-4 py-10 text-bone">
          <h1 className="font-display text-3xl font-semibold">{SITE_NAME}</h1>
          <p className="mt-4 text-mist">
            Scan GitHub repositories for PolinRider and npm supply-chain malware without cloning them. Install the{" "}
            <strong>{CLI_PACKAGE}</strong> npm package to guard local <code>npm run dev</code>, <code>start</code>, and{" "}
            <code>build</code>.
          </p>
          <p className="mt-4">
            <a href="/cli">reposhield-cli install docs</a>
            {" · "}
            <a href="https://www.npmjs.com/package/reposhield-cli">npm package</a>
          </p>
        </main>
      </noscript>
      <Dashboard />
    </>
  );
}
