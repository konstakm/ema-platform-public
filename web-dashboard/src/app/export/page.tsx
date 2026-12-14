'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  BookOpenCheck,
  ShieldCheck,
  BarChart3,
  Code2,
  Eye,
} from 'lucide-react';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { buildStudyExport, downloadCsv, downloadText } from '@/utils/exportStudy';
import { getErrorMessage } from '@/types/ema';
import { useFeedback } from '@/components/UI/FeedbackProvider';
import { InfoGuide } from '@/components/UI/InfoGuide';
import { Switch } from '@/components/UI/Switch';
import { logAudit } from '@/utils/audit';
import { loadResearcherSettings } from '@/utils/userSettings';

function slug(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'study'
  );
}

/** Single-pass RFC-4180 CSV parser for the live preview table (handles quoted commas & newlines) */
function parseCsvPreview(csv: string, maxRows = 5): { headers: string[]; rows: string[][] } {
  const clean = csv.replace(/^\uFEFF/, '');
  const parsed: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(cell);
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.length > 0)) parsed.push(row);
      row = [];
      cell = '';
      if (parsed.length >= maxRows + 1) break;
    } else {
      cell += ch;
    }
  }
  if ((cell.length > 0 || row.length > 0) && parsed.length < maxRows + 1) {
    row.push(cell);
    parsed.push(row);
  }

  if (parsed.length === 0) return { headers: [], rows: [] };
  return { headers: parsed[0], rows: parsed.slice(1, maxRows + 1) };
}

function escapeScriptString(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

function buildRScript(base: string, studyName: string): string {
  const safeName = escapeScriptString(studyName);
  const safeBase = escapeScriptString(base);
  return `# Auto-generated R analysis starter for "${safeName}"
# Place this file in the same folder as your exported CSV files.

library(readr)
library(dplyr)
library(ggplot2)

answers    <- read_csv("${safeBase}-answers.csv", show_col_types = FALSE)
codebook   <- read_csv("${safeBase}-codebook.csv", show_col_types = FALSE)
compliance <- read_csv("${safeBase}-compliance.csv", show_col_types = FALSE)

# 1. Manuscript Methods summary (overall adherence & latency)
cat("Participants:", nrow(compliance), "\\n")
cat("Mean adherence (%):", round(mean(compliance$compliance_percent, na.rm = TRUE), 1), "\\n")
cat("Median response latency (sec):", median(answers$response_latency_sec, na.rm = TRUE), "\\n")

# 2. Daily mean trajectory for numeric/slider items
numeric_items <- answers %>%
  filter(!is.na(answer_number), !is.na(study_day)) %>%
  group_by(question_text, study_day) %>%
  summarise(mean_val = mean(answer_number, na.rm = TRUE), n = n(), .groups = "drop")

print(head(numeric_items, 12))

# 3. Quick trajectory plot
ggplot(numeric_items, aes(x = study_day, y = mean_val, color = question_text)) +
  geom_line(linewidth = 1) +
  geom_point(size = 2) +
  theme_minimal() +
  labs(title = "${safeName} — Daily Means", x = "Study Day", y = "Mean Score")
`;
}

function buildPythonScript(base: string, studyName: string): string {
  const safeName = escapeScriptString(studyName);
  const safeBase = escapeScriptString(base);
  return `# Auto-generated Python (pandas) analysis starter for "${safeName}"
# Place this script in the same folder as your exported CSV files.
import pandas as pd

STUDY_NAME = "${safeName}"
answers = pd.read_csv("${safeBase}-answers.csv")
codebook = pd.read_csv("${safeBase}-codebook.csv")
compliance = pd.read_csv("${safeBase}-compliance.csv")

print("Study:", STUDY_NAME)
print(f"Participants: {len(compliance)}")
if "compliance_percent" in compliance.columns:
    print(f"Mean adherence: {compliance['compliance_percent'].mean():.1f}%")
if "response_latency_sec" in answers.columns:
    print(f"Median response latency: {answers['response_latency_sec'].median():.1f} sec")

# Daily mean score per numeric/slider question
numeric = answers.dropna(subset=["answer_number", "study_day"])
summary = (
    numeric.groupby(["question_text", "study_day"])["answer_number"]
    .agg(["count", "mean", "std"])
    .reset_index()
)
print("\\nDaily summary (first 10 rows):")
print(summary.head(10).to_string(index=False))
`;
}

export default function ExportPage() {
  const { activeStudy, loading: studyLoading } = useStudy();
  const { toast } = useFeedback();
  // Starts from the "Exclude test accounts from exports" setting.
  const [includeTest, setIncludeTest] = useState(() => !loadResearcherSettings().excludeTestByDefault);
  const [busy, setBusy] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewData, setPreviewData] = useState<{
    answers: string;
    answerCount: number;
    participantCount: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    async function loadPreview() {
      if (!activeStudy) {
        setPreviewData(null);
        return;
      }
      setPreviewLoading(true);
      try {
        const res = await buildStudyExport(activeStudy.id, includeTest);
        if (!active) return;
        setPreviewFailed(false);
        setPreviewData({
          answers: res.answers,
          answerCount: res.answerCount,
          participantCount: res.participantCount,
        });
      } catch {
        if (!active) return;
        setPreviewData(null);
        setPreviewFailed(true);
      } finally {
        if (active) setPreviewLoading(false);
      }
    }
    loadPreview();
    return () => {
      active = false;
    };
  }, [activeStudy, includeTest]);

  const parsedPreview = useMemo(() => {
    if (!previewData?.answers) return { headers: [], rows: [] };
    return parseCsvPreview(previewData.answers, 5);
  }, [previewData]);

  // Pick the most readable columns for the compact preview table
  const previewCols = useMemo(() => {
    const preferred = [
      'participant',
      'study_day',
      'survey',
      'question_text',
      'answer_number',
      'answer',
      'response_latency_sec',
    ];
    const indices = preferred
      .map((name) => parsedPreview.headers.indexOf(name))
      .filter((idx) => idx >= 0);
    if (indices.length > 0) return indices;
    return parsedPreview.headers.slice(0, 6).map((_, idx) => idx);
  }, [parsedPreview]);

  const stamp = new Date().toISOString().slice(0, 10);
  const baseName = `${slug(activeStudy?.name || 'study')}-${stamp}`;

  const run = async () => {
    if (!activeStudy) return;
    setBusy(true);
    try {
      const result = await buildStudyExport(activeStudy.id, includeTest);
      downloadCsv(`${baseName}-answers.csv`, result.answers);
      downloadCsv(`${baseName}-codebook.csv`, result.codebook);
      downloadCsv(`${baseName}-compliance.csv`, result.compliance);
      void logAudit(activeStudy.id, 'Data exported', `${result.answerCount} answers, ${result.participantCount} participants${includeTest ? ' (incl. test accounts)' : ''}`);
      toast(
        `Exported ${result.answerCount} answers (${result.participantCount} participants) + codebook + compliance report.`,
        'success'
      );
    } catch (e) {
      toast(`Export failed: ${getErrorMessage(e)}`, 'error');
    }
    setBusy(false);
  };

  const handleDownloadR = () => {
    if (!activeStudy) return;
    downloadText(`analyze_${slug(activeStudy.name)}.R`, buildRScript(baseName, activeStudy.name));
    toast('Downloaded R starter script.', 'success');
  };

  const handleDownloadPython = () => {
    if (!activeStudy) return;
    downloadText(
      `analyze_${slug(activeStudy.name)}.py`,
      buildPythonScript(baseName, activeStudy.name)
    );
    toast('Downloaded Python (pandas) starter script.', 'success');
  };

  return (
    <div className="page-enter">
      <header style={{ marginBottom: 'var(--space-6)' }}>
        <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>{'Data Export & Analysis Kit'}</h1>
        <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
          {/* No study name here: it arrives after the page and would rewrap this line. The header shows it. */}
          {activeStudy || studyLoading
            ? 'Analysis-ready UTF-8 CSV deliverables and starter scripts for this study'
            : 'Select an active study first'}
        </p>
      </header>

      <InfoGuide
        storageKey="data_export"
        defaultOpen={true}
        title="What does Export Data do? (Plain-language guide + examples)"
        summary="Exporting downloads all anonymous survey answers collected from participants onto your computer as clean spreadsheet tables (.csv). No names, emails, or IP addresses are ever included."
        examples={[
          {
            label: 'Excel & Google Sheets',
            text: 'Double-click "-answers.csv" to open directly in Excel. Filter by participant_code or plot mood scores across study_day (Day 1, Day 2, …) in 2 clicks.',
          },
          {
            label: 'SPSS / JASP / Jamovi',
            text: 'Import "-answers.csv" (one row per answer) and use "-codebook.csv" to see every question’s exact scale anchors and units.',
          },
          {
            label: 'R & Python (Multilevel Models)',
            text: 'Download our auto-generated R or Python starter script below — it already points to your study’s exact filenames and computes adherence and daily means.',
          },
          {
            label: 'Paper Methods Section',
            text: 'Open "-compliance.csv" to copy-paste your participants’ exact completion rate (%), missed surveys, and median time to answer (seconds) straight into your manuscript.',
          },
        ]}
        tip="Leave 'Include Test Participants' unchecked for your final analysis so your own trial runs stay out of your real research dataset."
      />

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: 'var(--space-5)',
          marginBottom: 'var(--space-5)',
        }}
      >
        <div className="bento-card" style={{ padding: 'var(--space-5)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
            <FileSpreadsheet size={20} style={{ color: 'var(--foreground)' }} />
            <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>1. Answers (-answers.csv)</h3>
          </div>
          <p style={{ margin: 0, color: 'var(--foreground-muted)', fontSize: 'var(--text-sm)', lineHeight: 1.55 }}>
            One row per answer, with the anonymous participant code. Includes{' '}
            <code style={{ fontFamily: 'var(--font-mono)' }}>study_day</code>,{' '}
            <code style={{ fontFamily: 'var(--font-mono)' }}>answer_number</code>,{' '}
            <code style={{ fontFamily: 'var(--font-mono)' }}>answer_en</code> (a choice in English, whatever language it was answered in), and{' '}
            <code style={{ fontFamily: 'var(--font-mono)' }}>response_latency_sec</code>.
          </p>
        </div>

        <div className="bento-card" style={{ padding: 'var(--space-5)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
            <BookOpenCheck size={20} style={{ color: 'var(--foreground)' }} />
            <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>2. Codebook (-codebook.csv)</h3>
          </div>
          <p style={{ margin: 0, color: 'var(--foreground-muted)', fontSize: 'var(--text-sm)', lineHeight: 1.55 }}>
            Complete variable dictionary of every survey item, wording, slider/Likert anchors, units, optional flags, and conditional{' '}
            <code style={{ fontFamily: 'var(--font-mono)' }}>show_if</code>{' '}rules.
          </p>
        </div>

        <div className="bento-card" style={{ padding: 'var(--space-5)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
            <BarChart3 size={20} style={{ color: 'var(--foreground)' }} />
            <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>3. Answer rate (-compliance.csv)</h3>
          </div>
          <p style={{ margin: 0, color: 'var(--foreground-muted)', fontSize: 'var(--text-sm)', lineHeight: 1.55 }}>
            For each participant: surveys sent, answered and missed, answer rate %, and median time to answer. Ready for your methods section.
          </p>
        </div>
      </div>

      {/* Download & Starter Scripts Card */}
      <section className="bento-card" style={{ padding: 'var(--space-6)', marginBottom: 'var(--space-5)' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            padding: 'var(--space-3) var(--space-4)',
            borderRadius: 'var(--radius-md)',
            background: 'var(--gradient-chip)',
            color: 'var(--foreground)',
            fontSize: 'var(--text-sm)',
            fontWeight: 500,
            marginBottom: 'var(--space-5)',
          }}
        >
          <ShieldCheck size={17} style={{ flexShrink: 0 }} />
          <span>
            Opens correctly in Excel, R, SPSS, Stata, JASP and Python, including letters like ä and ö.
          </span>
        </div>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 'var(--space-3)',
            marginBottom: 'var(--space-5)',
            cursor: 'pointer',
            fontWeight: 500,
          }}
        >
          <Switch
            ariaLabel="Include accounts flagged as Test Participants"
            checked={includeTest}
            onCheckedChange={setIncludeTest}
          />
          <span>Include accounts flagged as Test Participants</span>
        </label>

        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn btn-primary" onClick={run} disabled={busy || !activeStudy}>
            <Download size={17} />
            <span>{busy ? 'Generating 3 CSV files...' : 'Download 3 CSV Files'}</span>
          </button>

          <button type="button" className="btn" onClick={handleDownloadR} disabled={!activeStudy}>
            <Code2 size={16} />
            <span>Download R Starter (.R)</span>
          </button>

          <button type="button" className="btn" onClick={handleDownloadPython} disabled={!activeStudy}>
            <Code2 size={16} />
            <span>Download Python Starter (.py)</span>
          </button>
        </div>
      </section>

      {/* Live 5-Row Data Preview */}
      <section className="bento-card" style={{ padding: 'var(--space-6)', overflowX: 'auto' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 'var(--space-3)',
            flexWrap: 'wrap',
            marginBottom: 'var(--space-4)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Eye size={17} style={{ color: 'var(--foreground)' }} />
            <h2 style={{ margin: 0, fontSize: 'var(--text-base)' }}>Preview: first 5 rows</h2>
          </div>
          {previewData && (
            <span className="code-chip tabular-nums">
              {(previewData.answerCount === 1 ? `${previewData.answerCount} answer row` : `${previewData.answerCount} answer rows`)} · {(previewData.participantCount === 1 ? `${previewData.participantCount} participant` : `${previewData.participantCount} participants`)}
            </span>
          )}
        </div>

        {previewLoading ? (
          <div style={{ padding: 'var(--space-6)', textAlign: 'center', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            Building live preview...
          </div>
        ) : previewFailed ? (
          <div role="alert" style={{ padding: 'var(--space-6)', textAlign: 'center', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            Could not build the preview. Check your connection and reload the page.
          </div>
        ) : parsedPreview.rows.length === 0 ? (
          <div style={{ padding: 'var(--space-6)', textAlign: 'center', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            No recorded answers yet for the current filter. Try toggling “Include Test Participants” or submit a survey in the Participant App.
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-strong)', textAlign: 'left' }}>
                {previewCols.map((idx) => (
                  <th
                    key={idx}
                    style={{
                      padding: 'var(--space-2) var(--space-3)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: 'var(--text-xs)',
                      color: 'var(--foreground-muted)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {parsedPreview.headers[idx]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {parsedPreview.rows.map((row, rIdx) => (
                <tr key={rIdx} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  {previewCols.map((cIdx) => (
                    <td
                      key={cIdx}
                      style={{
                        padding: 'var(--space-2) var(--space-3)',
                        maxWidth: '240px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {row[cIdx] || '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
