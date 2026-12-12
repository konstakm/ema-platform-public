#!/usr/bin/env node
// Generates platform token files from design-tokens/tokens.json.
//   node scripts/build-tokens.mjs          write files
//   node scripts/build-tokens.mjs --check  exit 1 if generated files are stale (CI)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = JSON.parse(readFileSync(join(root, 'design-tokens/tokens.json'), 'utf8'));
const check = process.argv.includes('--check');

const ref = /^\{([a-z0-9-]+)\}$/;
const css = (v) => {
  const m = v.match(ref);
  return m ? `var(--primitive-${m[1]})` : v;
};
const hex = (v) => {
  const m = v.match(ref);
  if (!m) return v;
  if (!src.primitive[m[1]]) throw new Error(`Unknown primitive ${m[1]}`);
  return src.primitive[m[1]];
};
const BANNER = 'GENERATED from design-tokens/tokens.json by scripts/build-tokens.mjs — do not edit.';

// ---- CSS ----
const light = [];
const dark = [];
for (const [k, v] of Object.entries(src.primitive)) light.push(`  --primitive-${k}: ${v};`);
light.push('');
for (const [k, v] of Object.entries(src.color)) {
  light.push(`  --${k}: ${css(v.light)};`);
  if (v.dark && v.dark !== v.light) dark.push(`  --${k}: ${css(v.dark)};`);
}
light.push('');
for (const [k, v] of Object.entries(src.font)) light.push(`  --font-${k}: ${v};`);
light.push('');
for (const [k, v] of Object.entries(src.radius)) {
  light.push(`  --radius-${k}: ${v.px >= 9999 ? '9999px' : `${v.px / 16}rem`};${v.px < 9999 ? ` /* ${v.px}px */` : ''}`);
}
light.push('');
for (const [k, px] of Object.entries(src.space)) light.push(`  --space-${k}: ${px / 16}rem; /* ${px}px */`);
light.push('');
for (const [k, v] of Object.entries(src.fontSize.web)) light.push(`  --text-${k}: ${v};`);
light.push('');
for (const [k, v] of Object.entries(src.tracking ?? {})) light.push(`  --tracking-${k}: ${v};`);
for (const [k, v] of Object.entries(src.leading ?? {})) light.push(`  --leading-${k}: ${v};`);
light.push('');
for (const [i, v] of src.chart.entries()) light.push(`  --chart-${i + 1}: ${v};`);
light.push('');
if (src.motion) {
  const m = src.motion;
  if (m.easeOut) light.push(`  --ease-out: cubic-bezier(${m.easeOut.join(', ')});`);
  if (m.easeInOut) light.push(`  --ease-in-out: cubic-bezier(${m.easeInOut.join(', ')});`);
  if (m.easeSheet) light.push(`  --ease-drawer: cubic-bezier(${m.easeSheet.join(', ')});`);
  const durMap = {
    hoverMs: 'duration-hover',
    fadeMs: 'duration-fade',
    pressInMs: 'duration-press-in',
    pressOutMs: 'duration-press-out',
    dockSlideMs: 'duration-dock',
    segmentSlideMs: 'duration-segment',
    popoverEnterMs: 'duration-popover-enter',
    popoverExitMs: 'duration-popover-exit',
    modalEnterMs: 'duration-modal-enter',
    modalExitMs: 'duration-modal-exit',
    drawerMs: 'duration-drawer',
    toastEnterMs: 'duration-toast-enter',
    toastExitMs: 'duration-toast-exit',
  };
  for (const [key, cssName] of Object.entries(durMap)) {
    if (typeof m[key] === 'number') light.push(`  --${cssName}: ${m[key]}ms;`);
  }
  light.push('');
}
const gradientCss = (v) => v.replace(/\{([a-z0-9-]+)\}/g, 'var(--primitive-$1)');
for (const [k, v] of Object.entries(src.gradient)) {
  // A gradient is one value for both themes, or { light, dark }.
  light.push(`  --gradient-${k}: ${gradientCss(typeof v === 'string' ? v : v.light)};`);
  if (typeof v !== 'string' && v.dark) dark.push(`  --gradient-${k}: ${gradientCss(v.dark)};`);
}
light.push('');
dark.push('');
for (const [i, v] of (src.chartDark ?? []).entries()) dark.push(`  --chart-${i + 1}: ${v};`);
if (src.chartDark?.length) dark.push('');
for (const [k, v] of Object.entries(src.shadow)) {
  const name = k === 'default' ? 'shadow' : `shadow-${k}`;
  light.push(`  --${name}: ${v.light};`);
  if (v.dark) dark.push(`  --${name}: ${v.dark};`);
}
const cssOut = `/* ${BANNER} */\n:root {\n${light.join('\n')}\n}\n\n[data-theme='dark'] {\n${dark.join('\n').trimStart().replace(/^/, '  ')}\n}\n`;

// ---- Mobile TS ----
const colors = {};
const darkColors = {};
for (const v of Object.values(src.color)) {
  if (v.mobile) {
    colors[v.mobile] = hex(v.light);
    darkColors[v.mobile] = hex(v.dark ?? v.light);
  }
}
const fonts = {};
for (const [k, v] of Object.entries(src.font)) fonts[src.mobileFontKeys[k]] = v;
const radius = {};
for (const v of Object.values(src.radius)) if (v.mobile) radius[v.mobile] = v.mobilePx ?? v.px;
const tsOut = `/* ${BANNER} */\n\nexport const TOKENS = ${JSON.stringify(
  {
    colors,
    darkColors,
    fonts,
    radius,
    space: src.space,
    fontSize: src.fontSize.mobile,
    chart: src.chart,
    chartDark: src.chartDark ?? src.chart,
    motion: src.motion,
  },
  null,
  2
)} as const;\n`;

const targets = [
  [join(root, 'web-dashboard/src/app/tokens.generated.css'), cssOut],
  [join(root, 'mobile-app/constants/tokens.generated.ts'), tsOut],
];
let stale = false;
for (const [path, content] of targets) {
  if (check) {
    if (!existsSync(path) || readFileSync(path, 'utf8') !== content) {
      console.error(`stale: ${path}`);
      stale = true;
    }
  } else {
    writeFileSync(path, content);
    console.log(`wrote ${path}`);
  }
}
if (stale) process.exit(1);
