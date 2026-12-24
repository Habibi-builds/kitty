import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Nav } from "@/components/Nav";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  // Only addresses use it: let the main font have the first bytes on slow connections.
  preload: false,
});

export const metadata: Metadata = {
  title: "Kitty: savings circles with no one holding the money",
  description:
    "A rotating savings circle (ajo, susu, tanda) where shared rules on Stellar replace the person who collects.",
};

export const viewport: Viewport = {
  themeColor: "#f7f2ec",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <Nav />
        {children}
      </body>
    </html>
  );
}
