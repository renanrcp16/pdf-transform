import type { Metadata } from "next";
import "@/app/globals.css";

// Human-friendly site name used across metadata (title, OG, etc.)
const siteName = "PDF Transform";

// Short description used for SEO snippets + social previews
const siteDescription =
  "Merge PDFs, remove specific pages, and download results instantly.";

/**
 * Resolve the "base URL" of the site.
 *
 * Why we need this:
 * - Some metadata works best with absolute URLs (Open Graph images, canonical URLs).
 * - Next can build absolute URLs when `metadataBase` is provided.
 *
 * Strategy:
 * - Use NEXT_PUBLIC_SITE_URL if you have it (recommended for prod).
 * - Fallback to localhost for dev.
 */
function getSiteUrl() {
  const envUrl = process.env.NEXT_PUBLIC_SITE_URL;

  // If provided, ensure it starts with http(s).
  if (envUrl && /^https?:\/\//.test(envUrl)) return envUrl;

  // Local dev fallback
  return "http://localhost:3000";
}

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: siteName,
    template: `%s • ${siteName}`,
  },
  description: siteDescription,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-black text-zinc-100">{children}</body>
    </html>
  );
}
