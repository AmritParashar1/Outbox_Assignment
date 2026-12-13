import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: "ReachInbox · Email Scheduler",
  description:
    "Schedule, rate-limit and send cold emails with BullMQ, Redis, PostgreSQL, Elasticsearch and Slack alerts.",
};

export const viewport: Viewport = {
  themeColor: "#0b1024",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f5f6fa] font-sans text-slate-900 antialiased">
        {children}
        <Toaster
          richColors
          closeButton
          position="top-right"
          toastOptions={{
            style: {
              borderRadius: "14px",
              border: "1px solid rgba(226,232,240,0.9)",
            },
          }}
        />
      </body>
    </html>
  );
}
