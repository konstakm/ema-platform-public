import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import Sidebar from '@/components/Sidebar/Sidebar';
import AuthGate from '@/components/AuthGate/AuthGate';
import { StudyProvider } from '@/components/StudyContext/StudyContext';
import { FeedbackProvider } from '@/components/UI/FeedbackProvider';
import { PageHelpProvider } from '@/components/UI/PageHelpContext';
import { ClientProviders } from '@/components/UI/ClientProviders';
import { DisplayTimeBoundary } from '@/components/UI/DisplayTimeBoundary';
import { SkipLink } from '@/components/UI/SkipLink';
import { brand } from '@/config/brand';
import './globals.css';

export const metadata: Metadata = {
  // Routes set their own title through a layout.tsx next to the page (WCAG 2.4.2).
  title: {
    default: `${brand.appName} — ${brand.organizationName}`,
    template: `%s – ${brand.appName}`,
  },
  description: 'Institutional Ecological Momentary Assessment Researcher Workspace',
};

export const viewport: Viewport = {
  colorScheme: 'light dark',
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Every page is rendered per request: the Content-Security-Policy set in
  // src/proxy.ts carries a fresh nonce, which a prebuilt page cannot have.
  await connection();
  return (
    <html lang="en">
      <body>
        <ClientProviders>
          <FeedbackProvider>
            <AuthGate>
              <StudyProvider>
                <PageHelpProvider>
                  <div id="app-shell-frame">
                    <SkipLink />
                    <Sidebar />
                    <main id="main-content" tabIndex={-1}>
                      <DisplayTimeBoundary>{children}</DisplayTimeBoundary>
                    </main>
                  </div>
                </PageHelpProvider>
              </StudyProvider>
            </AuthGate>
          </FeedbackProvider>
        </ClientProviders>
      </body>
    </html>
  );
}
