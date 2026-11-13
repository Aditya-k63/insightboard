import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { AuthProvider } from '@/components/providers/auth-provider';

import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'InsightBoard - Product Analytics',
    template: '%s | InsightBoard',
  },
  description:
    'InsightBoard is a multi-tenant product analytics service: an events ingestion API, pre-aggregated rollups and an interactive dashboard.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full bg-surface font-sans antialiased">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
