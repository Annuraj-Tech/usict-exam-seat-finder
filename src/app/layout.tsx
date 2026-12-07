import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "USICT Exam Seat Finder — Instant Room & Desk Lookup",
  description:
    "Scan the notice board QR code and enter your enrollment number or name to find your exact exam hall, row, and desk.",
  icons: {
    icon: "/ipu-emblem.png",
    apple: "/ipu-emblem.png",
  },
  appleWebApp: {
    capable: true,
    title: "USICT Seats",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#0f172a",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased selection:bg-emerald-200 selection:text-emerald-950">
        {children}
      </body>
    </html>
  );
}
