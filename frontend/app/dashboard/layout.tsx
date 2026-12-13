"use client";

import { AuthProvider } from "@/components/auth-context";
import { DashboardShell } from "@/components/dashboard-shell";
import type { ReactNode } from "react";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <DashboardShell>{children}</DashboardShell>
    </AuthProvider>
  );
}
