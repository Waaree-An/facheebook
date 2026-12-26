export function resolvePublicSiteUrl(
  publicSiteUrl: string | undefined,
  renderExternalUrl: string | undefined,
  isProduction: boolean,
): string | null {
  const configuredUrl = publicSiteUrl?.trim() || renderExternalUrl?.trim();
  if (!configuredUrl) return null;

  const parsedUrl = new URL(configuredUrl);
  if (
    !["http:", "https:"].includes(parsedUrl.protocol) ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash ||
    (isProduction && parsedUrl.protocol !== "https:") ||
    (parsedUrl.pathname !== "/" && parsedUrl.pathname !== "")
  ) {
    throw new Error("PUBLIC_SITE_URL must be a public HTTPS origin in production, without a path, credentials, query, or fragment.");
  }
  return parsedUrl.origin;
}
