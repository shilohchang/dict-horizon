import type { Metadata } from "next";

import { AuthProvider } from "@/components/auth/auth-context";
import { AppShell } from "@/components/layout/app-shell";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BRAND } from "@/config/navigation";

import "./globals.css";

export const metadata: Metadata = {
  title: `${BRAND.displayNameZh} | ${BRAND.displayNameEn}`,
  description: BRAND.fullName,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full font-sans">
        <ThemeProvider>
          <TooltipProvider>
            <AuthProvider>
              <AppShell>{children}</AppShell>
            </AuthProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
