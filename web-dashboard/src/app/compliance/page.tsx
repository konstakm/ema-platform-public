'use client';

import { useEffect, useState } from 'react';
import { Download, ShieldCheck, FileText, Accessibility, Server, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { logAudit } from '@/utils/audit';

export const PLAN_TIERS = {
  open_pilot: {
    name: 'Open / Pilot',
    price: '0 €',
    slots: 10,
    procurement: 'Maksuton kokeilu ja SEMA3-siirtymät',
  },
  research_group: {
    name: 'Research Group',
    price: '1 950 €/v (1 150 €/6 kk)',
    slots: 300,
    procurement: 'Suora pienhankinta (< 5 000–10 000 €, ei kilpailutusta)',
  },
  clinical_lab: {
    name: 'Clinical & Lab',
    price: '4 900 €/v',
    slots: 1200,
    procurement: '48 kk arvo 19 600 € (alle 60 000 € kansallisen rajan)',
  },
  university_whitelabel: {
    name: 'University White-Label',
    price: '14 900 €/v (alk.)',
    slots: 5000,
    procurement: 'Tiedekunta/yliopisto · Haka SSO + Campus Seed -opinnäytetyöt',
  },
} as const;

type TierId = keyof typeof PLAN_TIERS;

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function CompliancePackPage() {
  const { activeStudy } = useStudy();
  const [tier, setTier] = useState<TierId>('research_group');
  const [activeSlots, setActiveSlots] = useState(0);
  const [archivedSlots, setArchivedSlots] = useState(0);
  const [retentionDate, setRetentionDate] = useState<string | null>(null);
  const [institution, setInstitution] = useState('University Research Centre');

  useEffect(() => {
    if (!activeStudy) return;
    Promise.all([
      supabase
        .from('studies')
        .select('plan_tier, retention_delete_at, institution_name')
        .eq('id', activeStudy.id)
        .maybeSingle(),
      supabase
        .from('participants')
        .select('id, status, is_test')
        .eq('study_id', activeStudy.id),
    ]).then(([sRes, pRes]) => {
      if (sRes.data?.plan_tier && sRes.data.plan_tier in PLAN_TIERS) {
        setTier(sRes.data.plan_tier as TierId);
      } else {
        setTier('open_pilot');
      }
      setRetentionDate(sRes.data?.retention_delete_at || null);
      setInstitution(sRes.data?.institution_name || 'University Research Centre');

      const list = ((pRes.data || []) as { id: string; status?: string | null; is_test?: boolean | null }[]).filter(
        (p) => !p.is_test
      );
      setActiveSlots(list.filter((p) => p.status !== 'archived' && p.status !== 'completed').length);
      setArchivedSlots(list.filter((p) => p.status === 'archived' || p.status === 'completed').length);
    });
  }, [activeStudy]);

  const currentTier = PLAN_TIERS[tier];
  const usagePct = Math.min(100, Math.round((activeSlots / currentTier.slots) * 100));

  const studyLabel = activeStudy?.name || 'EMA Study';

  const generateFullPack = () => {
    const today = new Date().toISOString().slice(0, 10);
    const md = `# EMA Hub – Yliopiston IT-, tietosuoja- ja saavutettavuuspaketti
Päivämäärä: ${today}
Tutkimus: ${studyLabel}
Organisaatio: ${institution}
Lisenssitaso: ${currentTier.name} (${currentTier.price}, ${currentTier.slots} aktiivista paikkaa)

---

## 1. Tietojenkäsittelysopimus (GDPR Art. 28 DPA -yhteenveto)
- **Rekisterinpitäjä:** ${institution}
- **Henkilötietojen käsittelijä:** EMA Hub -palveluntarjoaja
- **Käsiteltävät tiedot:** Pseudonymisoidut / anonyymit tutkimuskoodit (6-merkkinen satunnainen koodi), kyselyvastaukset, paradata-aikaleimat ja vapaaehtoinen tutkijachat. Osallistujilta ei kerätä nimeä, sähköpostia eikä puhelinnumeroa.
- **Tietojen sijainti:** 100 % EU/ETA-alue (Frankfurt / Tukholma, ei siirtoja EU/ETA-alueen ulkopuolelle).
- **Salaus:** TLS 1.3 siirrossa, AES-256 levossa. Tutkimusryhmäkohtainen eristys PostgreSQL Row-Level Security (RLS) -tasolla.

## 2. Alikäsittelijäluettelo (EU-hosting)
| Alikäsittelijä | Rooli | Sijainti |
| :--- | :--- | :--- |
| Supabase (AWS eu-central-1) | PostgreSQL-tietokanta, autentikointi, Edge Functions | EU (Frankfurt) |
| EU-web-isännöinti (Netlify / Vercel EU) | Tutkijapaneelin ja PWA:n staattinen jakelu | EU |
| Apple APNs / Google FCM | Push-ilmoitusten välitys (ei sisällä vastaustietoja) | Standardi mobiilivälitys |

## 3. Tietovuokaavio (Data Flow)
1. Tutkija kirjautuu hallintapaneeliin (Haka / eduGAIN / Entra ID SAML 2.0 tai sähköposti).
2. Osallistuja liittyy mobiilisovellukseen tutkimuskoodilla ja hyväksyy versioidun suostumuksen (esim. v1.0).
3. Sovellus luo anonyymin Supabase-istunnon ja 6-merkkisen osallistujakoodin.
4. Vastaukset ja paradata salataan TLS 1.3 -yhteydellä ja tallennetaan EU-tietokantaan.
5. Tutkija vie de-identifioidun CSV + koodikirja -aineiston; vienti kirjautuu muuttumattomaan audit-lokiin.

## 4. Tietojen säilytys ja automaattinen poisto (Retention Policy)
- **Suunniteltu poistoajankohta:** ${retentionDate || 'Määritetään tutkimusprotokollassa (suositus: enintään 12 kk aineistonkeruun päättymisestä)'}
- Tutkija voi arkistoida osallistujan (vapauttaa aktiivisen paikan) tai poistaa tutkimusaineiston pysyvästi tutkimuksen päätyttyä.

## 5. Saavutettavuusseloste (WCAG 2.1 AA – Laki digitaalisten palvelujen tarjoamisesta)
- **Palvelu:** EMA Hub -tutkijapaneeli ja osallistujasovellus
- **Vaatimustenmukaisuus:** Täyttää keskeiset WCAG 2.1 A- ja AA-tason vaatimukset (näppäimistönavigointi, ARIA-roolit ja -merkinnät, korkea värikontrasti ≥ 4.5:1, selkeät virheilmoitukset ja responsiivinen skaalaus 200 % asti).
- **Kielituki:** Suomi (FI) ja englanti (EN).
- **Saavutettavuuspalaute:** Ilmoita havaituista puutteista tutkimuksen yhteyshenkilölle tai palveluntarjoajalle; vastaamme 14 vuorokauden kuluessa.
`;
    downloadMarkdown(`EMA-Hub-IT-GDPR-WCAG-Pack-${today}.md`, md);
    void logAudit(activeStudy?.id, 'compliance_pack.downloaded', `IT/GDPR/WCAG pack downloaded for ${studyLabel}`);
  };

  const generateAccessibilityStatement = () => {
    const today = new Date().toISOString().slice(0, 10);
    const md = `# Saavutettavuusseloste – EMA Hub (WCAG 2.1 AA)
Päivitetty: ${today}
Organisaatio: ${institution}

Tämä saavutettavuusseloste koskee EMA Hub -tutkimusalustaa ja on laadittu digitaalisten palvelujen tarjoamisesta annetun lain (306/2019) mukaisesti.

## Saavutettavuuden tila
Palvelu täyttää kriittiset **WCAG 2.1 taso AA** -vaatimukset osittain/pääosin:
- Kaikki kysymystyypit (liukusäädin, Likert, monivalinta, tekstikenttä) toimivat ruudunlukijoilla ja näppäimistöllä.
- Värikontrastit täyttävät ≥ 4.5:1 -suhteen.
- Lomakkeet tukevat selainzoomausta (200 %) ja selkeitä kohdistuskehyksiä.

## Havaitut kehityskohteet (ei-kriittiset)
- Aikajanan graafinen esikatselu on täydennetty tekstuaalisella yhteenvedolla ruudunlukijoille.

## Palaute ja valvontaviranomainen
Saavutettavuuspalautteen voi lähettää tutkimuksen yhteyshenkilölle. Valvontaviranomaisena Suomessa toimii Traficom (saavutettavuusvaatimukset.fi).
`;
    downloadMarkdown(`EMA-Hub-Saavutettavuusseloste-WCAG21AA-${today}.md`, md);
    void logAudit(activeStudy?.id, 'accessibility_statement.downloaded', 'WCAG 2.1 AA statement downloaded');
  };

  return (
    <div className="fade-in" style={{ display: 'grid', gap: 'var(--space-5)' }}>
      <header>
        <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>University IT, GDPR &amp; Licensing Pack</h1>
        <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
          Attach this ready-made documentation package directly to your university IT / DPO ticket to speed up procurement approval from months to days.
        </p>
      </header>

      {/* Active Participant Slots & 4-Tier Model */}
      <section className="bento-card" style={{ padding: 'var(--space-6)', borderRadius: 'var(--radius-lg)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          <div>
            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-sage-deep)' }}>
              Active Participant Slots (Slot Recycling Enabled)
            </div>
            <h2 style={{ margin: 'var(--space-1) 0 0' }}>
              {activeSlots} / {currentTier.slots} active slots · {currentTier.name} ({currentTier.price})
            </h2>
            <p style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
              {archivedSlots} archived participant{archivedSlots === 1 ? '' : 's'} (freed slots, responses preserved) · {currentTier.procurement}
            </p>
          </div>
          <select
            className="ema-select"
            style={{ width: 'auto' }}
            value={tier}
            onChange={async (e) => {
              const prevTier = tier;
              const next = e.target.value as TierId;
              setTier(next);
              if (activeStudy) {
                const { data: updated, error } = await supabase
                  .from('studies')
                  .update({ plan_tier: next })
                  .eq('id', activeStudy.id)
                  .select('id');
                if (error || !updated || updated.length === 0) {
                  setTier(prevTier);
                }
              }
            }}
            aria-label="Preview license tier"
          >
            {(Object.keys(PLAN_TIERS) as TierId[]).map((k) => (
              <option key={k} value={k}>
                {PLAN_TIERS[k].name} — {PLAN_TIERS[k].price} ({PLAN_TIERS[k].slots} slots)
              </option>
            ))}
          </select>
        </div>

        <div style={{ height: 10, borderRadius: 999, background: 'var(--surface-muted)', overflow: 'hidden', marginTop: 'var(--space-4)' }}>
          <div style={{ width: `${Math.max(4, usagePct)}%`, height: '100%', background: 'var(--accent-sage-deep)', borderRadius: 999 }} />
        </div>
      </section>

      {/* Downloadable IT Ticket Documents */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 'var(--space-4)' }}>
        <div className="bento-card" style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 'var(--space-4)' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
              <ShieldCheck size={19} style={{ color: 'var(--accent-sage-deep)' }} />
              <h3 style={{ margin: 0 }}>Complete University IT &amp; GDPR Pack</h3>
            </div>
            <ul style={{ margin: 'var(--space-2) 0 0', paddingLeft: 'var(--space-5)', fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)', lineHeight: 1.65 }}>
              <li>GDPR Art. 28 DPA summary &amp; roles</li>
              <li>EU-only sub-processor register (Frankfurt / EU)</li>
              <li>Data flow diagram &amp; RLS isolation summary</li>
              <li>Data retention &amp; deletion policy ({retentionDate || 'configurable'})</li>
              <li>WCAG 2.1 AA Accessibility Statement (FI/EN)</li>
            </ul>
          </div>
          <button type="button" className="btn btn-primary" onClick={generateFullPack}>
            <Download size={16} />
            <span>Download Full IT &amp; GDPR Pack (.md)</span>
          </button>
        </div>

        <div className="bento-card" style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 'var(--space-4)' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
              <Accessibility size={19} style={{ color: 'var(--accent-sage-deep)' }} />
              <h3 style={{ margin: 0 }}>WCAG 2.1 AA Saavutettavuusseloste</h3>
            </div>
            <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)', lineHeight: 1.6 }}>
              Required for Finnish universities under <em>Laki digitaalisten palvelujen tarjoamisesta (306/2019)</em>. Ready to attach to procurement and ethics reviews.
            </p>
            <div style={{ marginTop: 'var(--space-3)', display: 'grid', gap: 'var(--space-1)', fontSize: 'var(--text-sm)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <CheckCircle2 size={14} style={{ color: 'var(--success)' }} />
                <span>Keyboard navigation, ARIA roles &amp; ≥ 4.5:1 contrast</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Server size={14} style={{ color: 'var(--success)' }} />
                <span>Haka (CSC) / eduGAIN / Entra ID SAML 2.0 ready</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <FileText size={14} style={{ color: 'var(--success)' }} />
                <span>Campus Seed: Free thesis use under University license</span>
              </div>
            </div>
          </div>
          <button type="button" className="btn" onClick={generateAccessibilityStatement}>
            <Download size={16} />
            <span>Download Saavutettavuusseloste (.md)</span>
          </button>
        </div>
      </section>
    </div>
  );
}
