import type { Metadata, Viewport } from "next";
import { CHROME } from "@/lib/theme";
import "./theme.css";
import "./globals.css";
import "./panels/agents.css";
import "./panels/ai.css";
import "./panels/analytics.css";
import "./panels/app.css";
import "./panels/briefs.css";
import "./panels/card-tip.css";
import "./panels/channels.css";
import "./panels/credit-bar.css";
import "./panels/crew-figure.css";
import "./panels/crew-page.css";
import "./panels/crew-replay.css";
import "./panels/crew.css";
import "./panels/cron.css";
import "./panels/dashboard.css";
import "./panels/data.css";
import "./panels/fixes.css";
import "./panels/flow.css";
import "./panels/focus.css";
import "./panels/inbox.css";
import "./panels/journey.css";
import "./panels/jump.css";
import "./panels/kind-filter.css";
import "./panels/markdown.css";
import "./panels/network.css";
import "./panels/pages.css";
import "./panels/priority-tasks.css";
import "./panels/projects.css";
import "./panels/proposal-checks.css";
import "./panels/repo-mark.css";
import "./panels/roast.css";
import "./panels/running.css";
import "./panels/services.css";
import "./panels/settings.css";
import "./panels/store-bar.css";
import "./panels/store-card.css";
import "./panels/theme.css";
import "./panels/toasts.css";
import "./panels/ui.css";
import "./panels/update-bar.css";
import "./panels/waiting.css";
import "./panels/week.css";
import "./panels/what-changed.css";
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
            __html: `try{var t=localStorage.getItem("collector.theme"),d=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(d)document.documentElement.classList.add("dark");document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.setAttribute("content",d?"${CHROME.dark}":"${CHROME.light}")})}catch(e){}`,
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
