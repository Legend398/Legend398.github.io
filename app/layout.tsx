import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import { Film } from "@/components/film/Film";
import { CHOOSE } from "@/components/film/mode";
import { HashHistory } from "@/components/HashHistory";
import { SiteHeader } from "@/components/SiteHeader";
import { profile } from "@/lib/portfolio";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const googleAnalyticsId = "G-E16DF8VNBS";

const anek = localFont({
  src: "./fonts/anek-latin.woff2",
  weight: "400 700",
  variable: "--font",
  display: "swap",
  adjustFontFallback: "Arial",
  declarations: [{ prop: "font-stretch", value: "100% 125%" }],
});

const title = `${profile.name}, founder of DVIndex and software engineer`;
const description = "I built DVIndex: all your databases, one IDE, and an AI data engineer that hit rank 5 on UC Berkeley’s DataAgentBench. Walk through my work in one 3D film.";

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: { default: title, template: `%s, ${profile.name}` },
  description,
  applicationName: profile.name,
  authors: [{ name: profile.name }],
  alternates: { canonical: "/" },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }] },
  openGraph: { title, description, type: "website", url: "/", siteName: profile.name },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#0b1628",
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={anek.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: CHOOSE }} />
      </head>
      <body>
        <Script src={`https://www.googletagmanager.com/gtag/js?id=${googleAnalyticsId}`} strategy="afterInteractive" />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', '${googleAnalyticsId}');
          `}
        </Script>
        <a className="skipLink" href="#main-content">
          Skip to main content
        </a>
        <Film>
          <SiteHeader />
        </Film>
        <HashHistory />
        {children}
      </body>
    </html>
  );
}
