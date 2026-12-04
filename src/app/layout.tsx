import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { PwaProvider } from "@/components/pwa-provider";
import { SPLASH_SEEN_ATTRIBUTE, SPLASH_SEEN_KEY } from "@/lib/splash";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Big numbers and headings: a grotesque with character, so the money reads
// like the headline it is.
const display = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "MoneyX",
  description: "Private, offline-friendly shared expense tracking",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "MoneyX",
  },
  icons: {
    apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Draws under the notch and home indicator; bars pad with safe-area insets.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f5f2" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0c0b" },
  ],
};

// Runs during HTML parsing, before first paint: applies the saved theme or
// falls back to the OS preference, so dark mode never flashes on load.
const themeInitScript = `(function(){try{var t=localStorage.getItem("theme");var d=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

// Also before first paint: a reload in a tab that already showed the opening
// splash hides it at once, rather than flashing it until hydration.
const splashInitScript = `(function(){try{if(sessionStorage.getItem(${JSON.stringify(SPLASH_SEEN_KEY)}))document.documentElement.setAttribute(${JSON.stringify(SPLASH_SEEN_ATTRIBUTE)},"")}catch(e){}})()`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${display.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: themeInitScript + ";" + splashInitScript,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <PwaProvider disable={process.env.NODE_ENV !== "production"}>
          {children}
        </PwaProvider>
      </body>
    </html>
  );
}
