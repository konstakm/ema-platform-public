'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/utils/supabase';

export interface Study {
  id: string;
  name: string;
  clinic_code: string;
  schedule_mode?: 'enrollment' | 'anchor_event' | 'manual';
  anchor_label?: string | null;
}

interface StudyContextType {
  activeStudy: Study | null;
  setActiveStudy: (study: Study | null) => void;
  studies: Study[];
  loading: boolean;
  /** Set when studies could not be loaded, so pages can say so. */
  error: string | null;
  retry: () => void;
}

const StudyContext = createContext<StudyContextType>({
  activeStudy: null,
  setActiveStudy: () => {},
  studies: [],
  loading: true,
  error: null,
  retry: () => {},
});

export const useStudy = () => useContext(StudyContext);

export function StudyProvider({ children }: { children: React.ReactNode }) {
  const [studies, setStudies] = useState<Study[]>([]);
  const [activeStudy, setActiveStudyState] = useState<Study | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function fetchStudies() {
      setLoading(true);
      setError(null);

      // A failure here used to be swallowed: every page filters by
      // activeStudy, so a database that could not be reached looked exactly
      // like a study with no data in it. Say which it is.
      const { data, error: err } = await supabase
        .from('studies')
        .select('*')
        .order('created_at', { ascending: true });

      if (cancelled) return;

      if (err) {
        setError(
          /timeout|fetch failed|NetworkError|Failed to fetch/i.test(err.message)
            ? 'Could not reach the database. It may be overloaded or paused — check the Supabase dashboard.'
            : err.message
        );
        setLoading(false);
        return;
      }

      if (!data || data.length === 0) {
        setStudies([]);
        setActiveStudyState(null);
        setError(null);
        setLoading(false);
        return;
      }

      setStudies(data);

      // Try to load saved study from local storage
      const savedId = localStorage.getItem('ema_active_study_id');
      if (savedId === '__none__') {
        setActiveStudyState(null);
      } else {
        const found = savedId ? data.find((s) => s.id === savedId) : undefined;
        const next = found ?? data[0];
        setActiveStudyState(next);
        localStorage.setItem('ema_active_study_id', next.id);
      }
      setLoading(false);
    }

    fetchStudies();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const setActiveStudy = useCallback((study: Study | null) => {
    setActiveStudyState((prev) => {
      if (
        prev?.id === study?.id &&
        prev?.name === study?.name &&
        prev?.clinic_code === study?.clinic_code &&
        prev?.schedule_mode === study?.schedule_mode &&
        prev?.anchor_label === study?.anchor_label
      ) {
        return prev;
      }
      return study;
    });
    if (study) {
      localStorage.setItem('ema_active_study_id', study.id);
    } else {
      localStorage.setItem('ema_active_study_id', '__none__');
    }
  }, []);

  const value = useMemo(
    () => ({ activeStudy, setActiveStudy, studies, loading, error, retry }),
    [activeStudy, setActiveStudy, studies, loading, error, retry]
  );

  return (
    <StudyContext.Provider value={value}>
      {children}
    </StudyContext.Provider>
  );
}
