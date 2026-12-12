import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Playfair_Display } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "TableFront — Reservations",
  description: "Commission-free reservations for restaurants, stays and appointments by TableFront.",
  // Home-screen app on iOS: full screen, own title and icon.
  appleWebApp: { capable: true, title: "TableFront", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png?v=2" },
  // Older iOS only opens full screen with the Apple-prefixed tag.
  other: { "apple-mobile-web-app-capable": "yes" },
};

// viewport-fit=cover lets the page reach under the notch and the home
// indicator; the header and the bottom bar add the safe-area insets back.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f5efe0",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${playfair.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
