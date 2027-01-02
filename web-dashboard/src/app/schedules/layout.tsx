import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'All sends' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
