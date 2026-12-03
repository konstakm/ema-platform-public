-- Additive migration: Multi-prompt daily ESM (1-8 random prompts/day with minimum spacing)
ALTER TABLE public.study_protocols
  ADD COLUMN IF NOT EXISTS prompts_per_day integer NOT NULL DEFAULT 1
    CHECK (prompts_per_day BETWEEN 1 AND 12),
  ADD COLUMN IF NOT EXISTS min_gap_minutes integer DEFAULT 90
    CHECK (min_gap_minutes IS NULL OR min_gap_minutes >= 15);

COMMENT ON COLUMN public.study_protocols.prompts_per_day IS
  'Number of staggered prompts per active day (e.g., 4x/day for classic ESM semi-random sampling).';
COMMENT ON COLUMN public.study_protocols.min_gap_minutes IS
  'Minimum spacing in minutes between consecutive prompts within the same day window.';
