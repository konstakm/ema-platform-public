'use client';

import { useEffect, useState } from 'react';
import { Palette, Save, ShieldAlert } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { BRAND_PRESETS, BrandPresetId } from '@/config/brand';
import { logAudit } from '@/utils/audit';

interface ThemeData {
  preset?: string;
  brandName?: string;
  orgName?: string;
  primaryColor?: string;
  accentColor?: string;
}

interface SafetyData {
  mode: 'anonymous_popup' | 'clinical_alert';
  crisisTitle_en?: string;
  crisisBody_en?: string;
  crisisTitle_fi?: string;
  crisisBody_fi?: string;
  crisisPhone?: string;
}

export default function StudyBrandingSafety({ studyId }: { studyId: string }) {
  const [institutionName, setInstitutionName] = useState('');
  const [consentVersion, setConsentVersion] = useState('v1.0');
  const [retentionDate, setRetentionDate] = useState('');
  const [planTier, setPlanTier] = useState('research_group');
  const [theme, setTheme] = useState<ThemeData>({
    preset: 'botanical-sage',
    brandName: 'EMA Hub',
    orgName: 'University Research Centre',
    // Persisted to studies.theme and read by the participant app: must be real
    // hex values, never CSS variables (they do not resolve outside the dashboard).
    primaryColor: BRAND_PRESETS['botanical-sage'].accentDeep,
    accentColor: BRAND_PRESETS['botanical-sage'].accent,
  });
  const [safety, setSafety] = useState<SafetyData>({
    mode: 'anonymous_popup',
    crisisTitle_en: 'Immediate Support Available',
    crisisBody_en: 'If you feel overwhelmed or unsafe, please contact crisis support immediately.',
    crisisTitle_fi: 'Välitöntä tukea on saatavilla',
    crisisBody_fi: 'Jos tunnet olosi ylikuormittuneeksi tai turvattomaksi, ota yhteyttä kriisiapuun.',
    crisisPhone: '09 2525 0111 (MIELI Kriisipuhelin) / 112',
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('studies')
      .select('institution_name, consent_version, retention_delete_at, plan_tier, theme, safety_config')
      .eq('id', studyId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        setInstitutionName(data.institution_name || '');
        setConsentVersion(data.consent_version || 'v1.0');
        setRetentionDate(data.retention_delete_at ? String(data.retention_delete_at).slice(0, 10) : '');
        setPlanTier(data.plan_tier || 'pilot');
        if (data.theme && Object.keys(data.theme).length > 0) {
          setTheme((prev) => ({ ...prev, ...(data.theme as ThemeData) }));
        }
        if (data.safety_config && Object.keys(data.safety_config).length > 0) {
          setSafety((prev) => ({ ...prev, ...(data.safety_config as SafetyData) }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [studyId]);

  const applyPreset = (id: BrandPresetId) => {
    const p = BRAND_PRESETS[id];
    setTheme((prev) => ({
      ...prev,
      preset: id,
      primaryColor: p.accentDeep,
      accentColor: p.accent,
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    const { data: updated, error } = await supabase
      .from('studies')
      .update({
        institution_name: institutionName.trim() || null,
        consent_version: consentVersion.trim() || 'v1.0',
        retention_delete_at: retentionDate || null,
        plan_tier: planTier,
        theme,
        safety_config: safety,
      })
      .eq('id', studyId)
      .select('id');

    if (error) {
      setMessage({ text: error.message, error: true });
    } else if (!updated || updated.length === 0) {
      setMessage({ text: 'Permission denied: only study owners or PIs can update branding and safety settings.', error: true });
    } else {
      await logAudit(
        studyId,
        'study.branding_safety_updated',
        `Brand: ${theme.brandName}, Consent: ${consentVersion}, Safety: ${safety.mode}`
      );
      setMessage({
        text: 'Saved! Participants entering this study code now receive the updated white-label theme and safety protocol dynamically.',
        error: false,
      });
    }
    setSaving(false);
  };

  return (
    <div style={{ display: 'grid', gap: 'var(--space-5)' }}>
      <section className="bento-card" style={{ padding: 'var(--space-7)', borderRadius: 'var(--radius-lg)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
          <Palette size={18} />
          <h2 style={{ margin: 0 }}>Dynamic White-Label Theme (Apple 4.3a)</h2>
        </div>
        <p style={{ color: 'var(--foreground-muted)', marginTop: 0, fontSize: 'var(--text-md)' }}>
          Participants use one shared mobile app. Entering your study code dynamically applies your institution&apos;s branding, colors, and consent version.
        </p>

        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
          {(Object.keys(BRAND_PRESETS) as BrandPresetId[]).map((presetKey) => {
            const p = BRAND_PRESETS[presetKey];
            const active = theme.preset === presetKey;
            return (
              <button
                key={presetKey}
                type="button"
                onClick={() => applyPreset(presetKey)}
                className="btn"
                style={{
                  borderColor: active ? p.accentDeep : undefined,
                  borderWidth: active ? 2 : 1,
                }}
              >
                <span
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 999,
                    background: p.accentDeep,
                    display: 'inline-block',
                  }}
                />
                <span>{presetKey}</span>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)' }}>
          <label>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              App Display Name
            </span>
            <input
              className="ema-input"
              value={theme.brandName || ''}
              onChange={(e) => setTheme((prev) => ({ ...prev, brandName: e.target.value }))}
              placeholder="e.g. Helsinki Mind EMA"
            />
          </label>
          <label>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Institution / Faculty Name
            </span>
            <input
              className="ema-input"
              value={institutionName}
              onChange={(e) => {
                setInstitutionName(e.target.value);
                setTheme((prev) => ({ ...prev, orgName: e.target.value }));
              }}
              placeholder="e.g. University of Helsinki · Dept. of Psychology"
            />
          </label>
          <label>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Primary Brand Color
            </span>
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(theme.primaryColor || '') ? theme.primaryColor : BRAND_PRESETS['botanical-sage'].accentDeep}
              onChange={(e) => setTheme((prev) => ({ ...prev, primaryColor: e.target.value }))}
              style={{ width: '100%', height: 42, borderRadius: 10, border: '1px solid var(--border-strong)' }}
            />
          </label>
          <label>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Consent Version (IRB Traceability)
            </span>
            <input
              className="ema-input"
              value={consentVersion}
              onChange={(e) => setConsentVersion(e.target.value)}
              placeholder="v1.0"
            />
          </label>
          <label>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Data Retention / Auto-Delete Date (GDPR)
            </span>
            <input
              type="date"
              className="ema-input"
              value={retentionDate}
              onChange={(e) => setRetentionDate(e.target.value)}
            />
          </label>
          <label>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Institutional License Tier
            </span>
            <select
              className="ema-select"
              value={planTier}
              onChange={(e) => setPlanTier(e.target.value)}
            >
              <option value="open_pilot">Open / Pilot (0 € · 10 slots)</option>
              <option value="research_group">Research Group (1 950 €/v · 300 slots)</option>
              <option value="clinical_lab">Clinical &amp; Lab (4 900 €/v · 1 200 slots)</option>
              <option value="university_whitelabel">University White-Label (14 900 €/v · 5 000+ slots)</option>
            </select>
          </label>
        </div>
      </section>

      <section className="bento-card" style={{ padding: 'var(--space-7)', borderRadius: 'var(--radius-lg)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
          <ShieldAlert size={18} />
          <h2 style={{ margin: 0 }}>Clinical Safety & Crisis Protocol (IRB Option A / B)</h2>
        </div>
        <p style={{ color: 'var(--foreground-muted)', marginTop: 0, fontSize: 'var(--text-md)' }}>
          Choose how the app reacts when a participant crosses a question&apos;s risk threshold (e.g. distress or SI item).
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--space-4)', marginBottom: 'var(--space-4)' }}>
          <label style={{ gridColumn: '1 / -1' }}>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              IRB Safety Mode
            </span>
            <select
              className="ema-select"
              value={safety.mode}
              onChange={(e) =>
                setSafety((prev) => ({
                  ...prev,
                  mode: e.target.value as SafetyData['mode'],
                }))
              }
            >
              <option value="anonymous_popup">
                Option B — Anonymous Study (Response-contingent crisis popup only, not monitored in real time)
              </option>
              <option value="clinical_alert">
                Option A — Clinical / Monitored Study (Crisis popup + real-time Safety Alert to clinical monitors)
              </option>
            </select>
          </label>

          <label>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Crisis Helpline / Emergency Contact
            </span>
            <input
              className="ema-input"
              value={safety.crisisPhone || ''}
              onChange={(e) => setSafety((prev) => ({ ...prev, crisisPhone: e.target.value }))}
            />
          </label>
          <label>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Popup Message (EN)
            </span>
            <input
              className="ema-input"
              value={safety.crisisBody_en || ''}
              onChange={(e) => setSafety((prev) => ({ ...prev, crisisBody_en: e.target.value }))}
            />
          </label>
          <label>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Popup Message (FI)
            </span>
            <input
              className="ema-input"
              value={safety.crisisBody_fi || ''}
              onChange={(e) => setSafety((prev) => ({ ...prev, crisisBody_fi: e.target.value }))}
            />
          </label>
        </div>

        {message && (
          <p
            style={{
              margin: '0 0 var(--space-3)',
              fontSize: 'var(--text-sm)',
              color: message.error ? 'var(--danger)' : 'var(--success)',
              fontWeight: 500,
            }}
          >
            {message.text}
          </p>
        )}

        <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
          <Save size={15} />
          <span>{saving ? 'Saving...' : 'Save Branding & Safety Settings'}</span>
        </button>
      </section>
    </div>
  );
}
