import type { Metadata, Viewport } from "next";
import { CHROME } from "@/lib/theme";
import "./theme.css";
import "./globals.css";
import "./motion.css";
import "@xyflow/react/dist/style.css";
import { FaviconBlink } from "@/components/favicon-blink";

export const metadata: Metadata = {
  title: "Collector",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Collector" },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: CHROME.light },
    { media: "(prefers-color-scheme: dark)", color: CHROME.dark },
  ],
  colorScheme: "light dark",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Source+Code+Pro:wght@400;500&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("collector.theme");if(t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(sessionStorage.getItem("collector.fade-in")==="1")document.documentElement.classList.add("fading-in")}catch(e){}`,
          }}
        />
      </head>
      <body id="top" data-build={process.env.BUILD_SHA ?? ""}>
        <FaviconBlink />
        {children}
      </body>
    </html>
  );
}
