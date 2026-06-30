import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WSL Pulse",
  description: "A highly visual, real-time observability dashboard for WSL2",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
