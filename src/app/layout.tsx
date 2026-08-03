import type { Metadata, Viewport } from "next";
import "./globals.css";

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
      <body className="min-h-screen bg-bg-deep text-text-primary antialiased">
        {children}
      </body>
    </html>
  );
}
