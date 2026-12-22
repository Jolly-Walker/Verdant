import type { Metadata, Viewport } from 'next';
import { Red_Hat_Display, Red_Hat_Text } from 'next/font/google';
import './globals.css';
import { RaggedEdge } from '@/components/moss/RaggedEdge';
import { WalletProvider } from '@/components/wallet/WalletProvider';
import { palette } from '@/tailwind.config';

const text = Red_Hat_Text({ subsets: ['latin'], variable: '--font-text', display: 'swap' });
const display = Red_Hat_Display({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Verdant: cross-chain yield execution',
  description: 'Discretionary cross-chain yield execution for on-chain power users',
};

export const viewport: Viewport = {
  themeColor: palette.floor.fern,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${text.variable} ${display.variable} antialiased`}>
        <RaggedEdge />
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
