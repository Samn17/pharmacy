import type { Metadata } from 'next';
import './globals.css';
import { Providers } from '@/components/providers';

export const metadata: Metadata = {
  title: 'Medical Store Management System | Internal Operations',
  description: 'Internal pharmacy operations, POS billing, and batch/expiry inventory management.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-sans min-h-screen bg-[#F3F7F5] text-slate-900">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
