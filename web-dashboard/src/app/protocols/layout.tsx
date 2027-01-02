import type { Metadata } from 'next';
import { brand } from '@/config/brand';

// Pages below this segment fill in the template, e.g. "Edit survey – EMA Survey Studio".
export const metadata: Metadata = {
  title: { default: 'Studies', template: `%s – ${brand.appName}` },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
