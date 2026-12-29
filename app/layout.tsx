import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "WAVstract",
  description: "Extract audio from any video — slow it down or speed it up, pitch and all.",
  applicationName: "WAVstract",
  // Home-screen app: the W mark (app/apple-icon.png) + standalone status bar.
  appleWebApp: {
    capable: true,
    title: "WAVstract",
    statusBarStyle: "black",
  },
  // Icons come from the file conventions: app/icon.svg (vector, browser tab),
  // app/icon.png (512), app/apple-icon.png (180, iOS home screen),
  // app/favicon.ico (legacy), and app/manifest.ts (Android / maskable).
};

export const viewport: Viewport = {
  themeColor: "#111113",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
