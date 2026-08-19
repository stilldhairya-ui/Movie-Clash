import type { Metadata, Viewport } from "next";
import { Cinzel } from "next/font/google";
import { GoogleAnalytics } from "@next/third-parties/google";
import "./globals.css";

const cinzel = Cinzel({
  subsets: ["latin"],
  weight: ["500", "700", "900"],
  display: "swap",
  variable: "--font-cinzel",
});

export const metadata: Metadata = {
  title: {
    default: "Movie Clash",
    template: "%s | Movie Clash",
  },
  description:
    "Guess a movie nobody else will guess. Create a room, invite friends, and find out who the real movie buff is.",
  keywords: ["movies", "guess", "multiplayer", "trivia", "game", "friends", "clash"],
  openGraph: {
    title: "Movie Clash",
    description: "Guess a movie nobody else will guess.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#09090b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className={`${cinzel.variable} min-h-screen bg-bg-deep text-text-primary antialiased`}>
        <GoogleAnalytics gaId={process.env.NEXT_PUBLIC_GA_ID!} />
        {children}
      </body>
    </html>
  );
}
