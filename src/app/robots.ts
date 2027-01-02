/**
 * robots.txt generation
 *
 * - Allows all crawlers on public pages
 * - Blocks authenticated areas (/broker/, /api/, /admin/)
 * - References the sitemap
 */
import type { MetadataRoute } from "next";
import { getCanonicalSiteUrl } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  const BASE_URL = getCanonicalSiteUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/broker/", "/api/", "/admin/", "/search", "/dc/"],
      },
      {
        userAgent: "GPTBot",
        allow: ["/pulse/", "/insight/", "/agora/", "/services/", "/deal/"],
        disallow: ["/broker/", "/api/", "/admin/", "/search", "/dc/"],
      },
      {
        userAgent: "ClaudeBot",
        allow: ["/pulse/", "/insight/", "/agora/", "/services/", "/deal/"],
        disallow: ["/broker/", "/api/", "/admin/", "/search", "/dc/"],
      },
      {
        userAgent: "PerplexityBot",
        allow: ["/pulse/", "/insight/", "/agora/", "/services/", "/deal/"],
        disallow: ["/broker/", "/api/", "/admin/", "/search", "/dc/"],
      },
      {
        userAgent: "Google-Extended",
        allow: ["/pulse/", "/insight/", "/agora/", "/services/", "/deal/"],
        disallow: ["/broker/", "/api/", "/admin/", "/search", "/dc/"],
      },
      {
        userAgent: "anthropic-ai",
        allow: ["/pulse/", "/insight/", "/agora/", "/services/", "/deal/"],
        disallow: ["/broker/", "/api/", "/admin/", "/search", "/dc/"],
      },
      {
        userAgent: [
          "meta-externalagent",
          "meta-webindexer",
          "Bytespider",
          "CCBot",
          "Amazonbot",
          "SemrushBot",
          "AhrefsBot",
          "seranking-backlinks",
        ],
        disallow: "/",
      },
    ],
    sitemap: `${BASE_URL}/sitemap.xml`,
    host: BASE_URL,
  };
}
