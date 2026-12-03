'use client';

import { createContext, useContext, useState } from 'react';
import type { InfoExample } from './InfoGuide';

export interface ActivePageGuide {
  storageKey: string;
  title: string;
  summary: string;
  examples?: InfoExample[];
  tip?: string;
}

export interface LaunchpadStep {
  step: string;
  title: string;
  desc: string;
  done: boolean;
  href: string;
  cta: string;
}

export interface LaunchpadData {
  readyCount: number;
  totalCount: number;
  steps: LaunchpadStep[];
  onTestParticipant?: () => void;
  launchingTest?: boolean;
}

interface PageHelpContextValue {
  guide: ActivePageGuide | null;
  setGuide: (guide: ActivePageGuide | null) => void;
  launchpad: LaunchpadData | null;
  setLaunchpad: (launchpad: LaunchpadData | null) => void;
}

const PageHelpContext = createContext<PageHelpContextValue>({
  guide: null,
  setGuide: () => {},
  launchpad: null,
  setLaunchpad: () => {},
});

export function PageHelpProvider({ children }: { children: React.ReactNode }) {
  const [guide, setGuide] = useState<ActivePageGuide | null>(null);
  const [launchpad, setLaunchpad] = useState<LaunchpadData | null>(null);

  return (
    <PageHelpContext.Provider value={{ guide, setGuide, launchpad, setLaunchpad }}>
      {children}
    </PageHelpContext.Provider>
  );
}

export function usePageHelp() {
  return useContext(PageHelpContext);
}
