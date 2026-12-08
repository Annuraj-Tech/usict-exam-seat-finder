import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "USICT Examination Seating Allocation System — GGSIPU",
  description:
    "Examination hall, row, and desk assignment portal for Guru Gobind Singh Indraprastha University (USICT).",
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
