/**
 * Centralized White-Label & Institutional Branding Configuration.
 *
 * When deploying EMA Hub for a university, hospital, or research group,
 * edit this single file (or set NEXT_PUBLIC_BRAND_* environment variables)
 * to rebrand the entire Researcher Dashboard in minutes.
 */

export type BrandPresetId = 'botanical-sage' | 'nordic-forest' | 'university-navy' | 'oxford-slate';

export interface BrandPalette {
  accent: string;        // Primary botanical/institutional accent (#8BA66B)
  accentDeep: string;    // Accessible high-contrast accent for text/icons on white (#46632E)
  canvas: string;        // Warm outer app background (#EEF1EA)
  ink: string;           // Primary pill CTA & active tab ink (#0F0F0F)
  tint: string;          // Soft secondary tint (#C5D2B5)
  alertWarm: string;     // Editorial spotlight / readiness accent (#D45B3E)
}

export const BRAND_PRESETS: Record<BrandPresetId, BrandPalette> = {
  'botanical-sage': {
    accent: '#8BA66B',
    accentDeep: '#46632E',
    canvas: '#EEF1EA',
    ink: '#0F0F0F',
    tint: '#C5D2B5',
    alertWarm: '#D45B3E',
  },
  'nordic-forest': {
    accent: '#4F7CAC',
    accentDeep: '#2C5278',
    canvas: '#EDF2F6',
    ink: '#0F172A',
    tint: '#C4D7E8',
    alertWarm: '#C85A32',
  },
  'university-navy': {
    accent: '#3B6698',
    accentDeep: '#1E3A5F',
    canvas: '#EFF2F6',
    ink: '#0B1324',
    tint: '#CBD6E4',
    alertWarm: '#B45309',
  },
  'oxford-slate': {
    accent: '#64748B',
    accentDeep: '#334155',
    canvas: '#F1F3F5',
    ink: '#111315',
    tint: '#CBD5E1',
    alertWarm: '#C2410C',
  },
};

const activePresetId =
  (process.env.NEXT_PUBLIC_BRAND_PRESET as BrandPresetId) || 'botanical-sage';

export const brand = {
  appName: process.env.NEXT_PUBLIC_BRAND_NAME || 'EMA Hub',
  organizationName:
    process.env.NEXT_PUBLIC_BRAND_ORG || 'Research Survey Platform',
  departmentBadge:
    process.env.NEXT_PUBLIC_BRAND_DEPT || 'Institutional Edition',
  supportEmail:
    process.env.NEXT_PUBLIC_BRAND_SUPPORT_EMAIL || 'ethics-support@institution.edu',
  complianceNote:
    process.env.NEXT_PUBLIC_BRAND_COMPLIANCE ||
    'GDPR De-Identified · Row-Level Security Enforced',
  supportedLocales: [
    { code: 'en', short: 'EN', label: 'English' },
    { code: 'fi', short: 'FI', label: 'Suomi' },
  ] as const,
  presetId: activePresetId,
  palette: BRAND_PRESETS[activePresetId] || BRAND_PRESETS['botanical-sage'],
};
