'use client';

import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { StableLabel } from '@/components/UI/Button';

const LANGS = [
  { code: 'fi', label: 'Suomi' },
  { code: 'en', label: 'English' },
] as const;

const FIELDS: { key: string; label: string; long?: boolean; rows?: number; hint?: string }[] = [
  { key: 'consent_title', label: 'Consent: title', long: true, rows: 2 },
  { key: 'consent_body', label: 'Consent: text', long: true, hint: 'Shown before the participant joins. They accept it to take part.' },
  { key: 'accept_button', label: 'Consent: accept button' },
  { key: 'cancel_button', label: 'Consent: cancel button' },
  { key: 'privacy_button', label: 'Consent: privacy notice link' },
  { key: 'privacy_title', label: 'Privacy notice: title' },
  { key: 'privacy_body', label: 'Privacy notice: text', long: true },
  { key: 'session_date_subtitle', label: 'Session date prompt', long: true, hint: 'Shown when participants pick the date of their session.' },
];

type Texts = Record<string, Record<string, string>>;

// What participants read in the app: consent, privacy notice and the
// session-date prompt, per language. Empty fields fall back to the texts
// built into the app. Only owners can save (the database enforces it).
export default function StudyTexts({ studyId }: { studyId: string }) {
  const [texts, setTexts] = useState<Texts>({});
  const [lang, setLang] = useState<'fi' | 'en'>('fi');
  const [saving, setSaving] = useState(false);
  // Saving replaces all texts at once, so it waits until they have loaded:
  // otherwise empty fields would overwrite the saved texts.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const loaded = loadedFor === studyId;
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('studies')
      .select('participant_texts')
      .eq('id', studyId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setMessage({ text: 'Could not load the texts. Reload the page to try again.', error: true });
          return;
        }
        setTexts((data?.participant_texts as Texts) ?? {});
        setLoadedFor(studyId);
      });
    return () => {
      cancelled = true;
    };
  }, [studyId]);

  const set = (key: string, value: string) =>
    setTexts((prev) => ({ ...prev, [lang]: { ...(prev[lang] ?? {}), [key]: value } }));

  const save = async () => {
    setSaving(true);
    setMessage(null);
    // Drop empty fields so the app's built-in texts apply to them.
    const cleaned: Texts = {};
    for (const [l, fields] of Object.entries(texts)) {
      const kept = Object.fromEntries(Object.entries(fields).filter(([, v]) => v.trim() !== ''));
      if (Object.keys(kept).length > 0) cleaned[l] = kept;
    }
    const { data, error } = await supabase
      .from('studies')
      .update({ participant_texts: cleaned })
      .eq('id', studyId)
      .select('id');
    if (error) setMessage({ text: error.message, error: true });
    else if (!data || data.length === 0) setMessage({ text: 'Only the study\'s owners can change these texts.', error: true });
    else setMessage({ text: 'Saved. Participants see the new texts the next time they open these screens.', error: false });
    setSaving(false);
  };

  const input: React.CSSProperties = {
    width: '100%',
    padding: 'var(--space-2) var(--space-3)',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--surface-border)',
    background: 'var(--background)',
    color: 'var(--foreground)',
    fontFamily: 'inherit',
    fontSize: 'var(--text-md)',
    boxSizing: 'border-box',
  };

  return (
    <section className="glass" style={{ marginTop: 'var(--space-8)', padding: 'var(--space-6)', borderRadius: 'var(--radius-lg)' }}>
      <h2 style={{ marginTop: 0 }}>Participant texts</h2>
      <p style={{ opacity: 0.7, marginTop: 0, fontSize: 'var(--text-md)' }}>
        What participants read when they join: the consent text, the privacy notice and the session-date prompt. Leave a field empty to use the text built into the app.
      </p>

      <div
        role="group"
        aria-labelledby="participant-language-label"
        style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)', marginBottom: 'var(--space-4)' }}
      >
        <span
          id="participant-language-label"
          style={{ fontWeight: 600, fontSize: 'var(--text-md)', marginRight: 'var(--space-2)' }}
        >
          Participant language:
        </span>
        {LANGS.map((l) => (
          <button
            key={l.code}
            className={`btn ${lang === l.code ? 'btn-primary' : ''}`}
            onClick={() => setLang(l.code)}
            aria-pressed={lang === l.code}
            type="button"
          >
            {l.label}
          </button>
        ))}
      </div>

      {FIELDS.map((f) => (
        <label key={f.key} style={{ display: 'block', marginBottom: 'var(--space-4)' }}>
          <span style={{ display: 'block', fontWeight: 600, marginBottom: 'var(--space-1)', fontSize: 'var(--text-md)' }}>{f.label}</span>
          {f.long ? (
            <textarea
              rows={f.rows ?? (f.key.endsWith('_body') ? 10 : 3)}
              style={{ ...input, resize: 'vertical' }}
              value={texts[lang]?.[f.key] ?? ''}
              onChange={(e) => set(f.key, e.target.value)}
            />
          ) : (
            <input style={input} value={texts[lang]?.[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
          )}
          {f.hint && <small style={{ opacity: 0.6 }}>{f.hint}</small>}
        </label>
      ))}

      <button className="btn btn-primary" onClick={save} disabled={saving || !loaded}>
        <Save size={16} /> <StableLabel current={saving ? 'Saving...' : 'Save texts'} labels={['Saving...', 'Save texts']} />
      </button>
      {message && (
        <p style={{ color: message.error ? 'var(--danger)' : 'var(--primary)', fontSize: 'var(--text-md)', marginBottom: 0 }}>{message.text}</p>
      )}
    </section>
  );
}
