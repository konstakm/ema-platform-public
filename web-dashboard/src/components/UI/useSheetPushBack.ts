'use client';

import { useEffect, useSyncExternalStore } from 'react';

/**
 * Apple §12: a modal task pushes the page back. Every sheet, drawer and dialog calls this,
 * so they all sit at the same depth. Counted, because a confirm dialog can open on top of a drawer:
 * the page stays pushed back until the last one closes.
 */
let openSheets = 0;

export function useSheetPushBack(open: boolean) {
  useEffect(() => {
    if (!open) return;
    openSheets += 1;
    document.body.setAttribute('data-sheet-open', 'true');
    return () => {
      openSheets = Math.max(0, openSheets - 1);
      if (openSheets === 0) document.body.removeAttribute('data-sheet-open');
    };
  }, [open]);
}

/** Matches a media query, kept in step with the CSS breakpoint it names. False on the server. */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false
  );
}
