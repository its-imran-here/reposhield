/** Public site origin used for canonical URLs, Open Graph, sitemap, and JSON-LD. */
export function siteOrigin(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.AUTH_URL?.trim() ||
    "http://localhost:3000";
  try {
    return new URL(raw).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export function absoluteUrl(path = "/"): string {
  return new URL(path, `${siteOrigin()}/`).toString();
}

export const SITE_NAME = "RepoShield";
export const CLI_PACKAGE = "reposhield-cli";
export const NPM_PACKAGE_URL = "https://www.npmjs.com/package/reposhield-cli";
export const GITHUB_REPO_URL = "https://github.com/imran-webstudio/reposhild";
