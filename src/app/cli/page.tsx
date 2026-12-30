import type { Metadata } from "next";
import Link from "next/link";
import {
  absoluteUrl,
  CLI_PACKAGE,
  GITHUB_REPO_URL,
  NPM_PACKAGE_URL,
  SITE_NAME,
  siteOrigin,
} from "@/lib/site";

const title = `${CLI_PACKAGE} — PolinRider & npm malware pre-startup guard`;
const description =
  "Install reposhield-cli from npm to scan JavaScript and TypeScript projects for PolinRider supply-chain malware before npm run dev, start, or build. Detects malicious init droppers, obfuscated config payloads, and hijacked package scripts.";

export const metadata: Metadata = {
  title,
  description,
  keywords: [
    "reposhield-cli",
    "reposhield",
    "polinrider",
    "polinrider malware",
    "polinrider scanner",
    "npm malware scanner",
    "javascript malware detector",
    "nodejs supply chain security",
    "malicious init file",
    "predev security check",
    "obfuscated javascript scanner",
    "github repository malware",
  ],
  alternates: { canonical: absoluteUrl("/cli") },
  openGraph: {
    title,
    description,
    url: absoluteUrl("/cli"),
    siteName: SITE_NAME,
    type: "website",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
  },
  robots: { index: true, follow: true },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: CLI_PACKAGE,
      applicationCategory: "SecurityApplication",
      operatingSystem: "macOS, Linux, Windows",
      softwareVersion: "1.0.2",
      keywords:
        "reposhield-cli, polinrider, npm malware scanner, javascript malware detector, supply-chain security",
      downloadUrl: NPM_PACKAGE_URL,
      installUrl: NPM_PACKAGE_URL,
      url: absoluteUrl("/cli"),
      description,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
      author: {
        "@type": "Organization",
        name: "imran-webstudio",
        url: GITHUB_REPO_URL,
      },
    },
    {
      "@type": "WebPage",
      name: title,
      description,
      url: absoluteUrl("/cli"),
      isPartOf: { "@type": "WebSite", name: SITE_NAME, url: siteOrigin() },
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "How do I install reposhield-cli?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Run npm install --save-dev reposhield-cli, then npx reposhield to scan the current project. With install scripts allowed, the package adds predev, prestart, and prebuild hooks automatically.",
          },
        },
        {
          "@type": "Question",
          name: "What malware does reposhield-cli detect?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "RepoShield CLI targets PolinRider-style supply-chain patterns: extensionless init droppers, obfuscated JavaScript appended to config files, malicious package.json scripts, curl or wget piped into a shell, encoded PowerShell, VS Code task abuse, and suspicious payload filenames.",
          },
        },
        {
          "@type": "Question",
          name: "Is reposhield-cli the same as the reposhield package on npm?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "No. The npm package name is reposhield-cli. Install with npm install --save-dev reposhield-cli and run npx reposhield. Other packages named reposhield are unrelated products.",
          },
        },
      ],
    },
  ],
};

export default function CliSeoPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 text-bone sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <p className="text-xs uppercase tracking-[0.18em] text-mist">npm package</p>
      <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
        <span className="text-primary">{CLI_PACKAGE}</span> — PolinRider &amp; npm malware pre-startup guard
      </h1>
      <p className="mt-4 text-base leading-7 text-mist">{description}</p>

      <div className="mt-6 flex flex-wrap gap-3">
        <a href={NPM_PACKAGE_URL} className="btn-primary" rel="noopener noreferrer">
          View on npm ↗
        </a>
        <a href={GITHUB_REPO_URL} className="btn-ghost" rel="noopener noreferrer">
          GitHub repository ↗
        </a>
        <Link href="/" className="btn-quiet">
          Open RepoShield web scanner
        </Link>
      </div>

      <section className="pane mt-10 rounded-2xl px-5 py-5" aria-labelledby="install-heading">
        <h2 id="install-heading" className="font-display text-xl font-semibold">
          Install <code className="text-primary">{CLI_PACKAGE}</code>
        </h2>
        <p className="mt-2 text-sm leading-6 text-mist">
          Search Google or npm for <strong className="text-bone">reposhield-cli</strong>. The package name on the
          registry is exactly <code className="text-bone">reposhield-cli</code> — not <code className="text-bone">reposhield</code>.
        </p>
        <pre className="mt-4 overflow-x-auto rounded-xl border border-line bg-black/30 p-4 font-mono text-sm text-bone">
{`npm install --save-dev reposhield-cli
npx reposhield`}
        </pre>
      </section>

      <section className="mt-10 space-y-3" aria-labelledby="detect-heading">
        <h2 id="detect-heading" className="font-display text-xl font-semibold">
          What the CLI detects
        </h2>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-mist">
          <li>PolinRider-style obfuscated JavaScript hidden in config files</li>
          <li>Extensionless <code className="text-bone">init</code> droppers and known payload filenames</li>
          <li>Hijacked <code className="text-bone">package.json</code> scripts that run malware before <code className="text-bone">dev</code>, <code className="text-bone">start</code>, or <code className="text-bone">build</code></li>
          <li>
            <code className="text-bone">curl</code> / <code className="text-bone">wget</code> piped into a shell and encoded PowerShell
          </li>
          <li>VS Code task abuse and other repository-injection tricks used in supply-chain campaigns</li>
        </ul>
      </section>

      <section className="mt-10 space-y-3" aria-labelledby="protect-heading">
        <h2 id="protect-heading" className="font-display text-xl font-semibold">
          Automatic protection hooks
        </h2>
        <p className="text-sm leading-6 text-mist">
          When npm install scripts are allowed, <strong className="text-bone">reposhield-cli</strong> adds these
          scripts so every local startup is scanned first:
        </p>
        <pre className="overflow-x-auto rounded-xl border border-line bg-black/30 p-4 font-mono text-sm text-bone">
{`{
  "scripts": {
    "predev": "reposhield",
    "prestart": "reposhield",
    "prebuild": "reposhield"
  }
}`}
        </pre>
      </section>

      <section className="mt-10 space-y-4" aria-labelledby="faq-heading">
        <h2 id="faq-heading" className="font-display text-xl font-semibold">
          Frequently asked questions
        </h2>
        <article className="pane rounded-2xl px-5 py-4">
          <h3 className="text-sm font-semibold text-bone">How do I find reposhield-cli on Google or npm?</h3>
          <p className="mt-2 text-sm leading-6 text-mist">
            Search for the exact package name <strong className="text-bone">reposhield-cli</strong>, or phrases like
            “PolinRider npm malware scanner” and “predev malware guard”. Install from{" "}
            <a className="text-primary underline" href={NPM_PACKAGE_URL} rel="noopener noreferrer">
              npmjs.com/package/reposhield-cli
            </a>
            .
          </p>
        </article>
        <article className="pane rounded-2xl px-5 py-4">
          <h3 className="text-sm font-semibold text-bone">Does it replace antivirus?</h3>
          <p className="mt-2 text-sm leading-6 text-mist">
            No. <strong className="text-bone">reposhield-cli</strong> is a fast, local, pattern-based pre-startup guard
            for JavaScript/TypeScript repositories. It does not replace dependency auditing, secret rotation, or full
            malware analysis.
          </p>
        </article>
        <article className="pane rounded-2xl px-5 py-4">
          <h3 className="text-sm font-semibold text-bone">Where is the web scanner?</h3>
          <p className="mt-2 text-sm leading-6 text-mist">
            Use the <Link className="text-primary underline" href="/">RepoShield web app</Link> to scan GitHub
            repositories without cloning them. The CLI protects local <code className="text-bone">npm run</code>{" "}
            workflows on your machine.
          </p>
        </article>
      </section>

      <footer className="mt-12 border-t border-line pt-6 text-xs leading-5 text-faint">
        <p>
          Package: <code className="text-mist">{CLI_PACKAGE}</code> · Executable: <code className="text-mist">reposhield</code> ·
          License: MIT
        </p>
        <p className="mt-2">
          Keywords: PolinRider malware scanner, npm malware cleanup, JavaScript malware detector, Node.js supply-chain
          security, malicious init file detector, obfuscated config payload detector, predev security check.
        </p>
      </footer>
    </main>
  );
}
