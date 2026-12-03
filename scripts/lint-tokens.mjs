#!/usr/bin/env node
// Design-token lint (no dependencies). Fails on:
//   1. hardcoded hex colors in dashboard CSS/TSX and mobile TSX (use design tokens)
//   2. var(--name) references that no stylesheet or inline style ever declares
//   3. stale generated token files (same check as build-tokens.mjs --check)
// Intentional exceptions: add the file to HEX_ALLOWED with a reason, or put
// `token-lint-ignore` in a comment on the same line.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const HEX_ALLOWED = new Map([
  ['web-dashboard/src/config/brand.ts', 'white-label palette presets are data'],
  ['web-dashboard/src/components/UI/QrCode.tsx', 'QR codes must stay black on white in every theme'],
  ['web-dashboard/src/app/tokens.generated.css', 'generated'],
  ['mobile-app/constants/tokens.generated.ts', 'generated'],
]);

const dashboard = join(root, 'web-dashboard/src');
const mobile = [join(root, 'mobile-app/app'), join(root, 'mobile-app/components'), join(root, 'mobile-app/constants')];

function walk(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

const dashFiles = walk(dashboard, ['.css', '.tsx', '.ts']);
const mobileFiles = mobile.flatMap((d) => walk(d, ['.tsx', '.ts']));
const rel = (p) => relative(root, p);
const problems = [];

// 1. hex colors
const HEX = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}(?![0-9a-zA-Z_-])/g;
for (const file of [...dashFiles, ...mobileFiles]) {
  if (HEX_ALLOWED.has(rel(file))) continue;
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (line.includes('token-lint-ignore')) return;
    // mask-image alpha ("#000") and URL fragments are not colors
    const code = line.replace(/url\([^)]*\)/g, '').replace(/mask-image:[^;]*/g, '');
    for (const m of code.matchAll(HEX)) {
      // skip HTML entities / anchors like "#main" (letters beyond hex are excluded by the regex) and TS private fields
      if (/^#[0-9a-fA-F]{3,4}$/.test(m[0]) && !/[:\s('"`=]#/.test(code.slice(Math.max(0, m.index - 1), m.index + 1))) continue;
      problems.push(`${rel(file)}:${i + 1}  hardcoded color ${m[0]} — use a design token`);
    }
  });
}

// 2. undefined custom properties
const declared = new Set();
const used = [];
for (const file of dashFiles) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) declared.add(m[1]);
  for (const m of text.matchAll(/['"`](--[a-zA-Z0-9_-]+)['"`]/g)) declared.add(m[1]); // setProperty('--x') / style objects
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) used.push([file, i + 1, m[1]]);
  });
}
for (const [file, line, name] of used) {
  if (!declared.has(name)) problems.push(`${rel(file)}:${line}  var(${name}) is never declared`);
}

// 3. generated files up to date
const gen = spawnSync('node', [join(root, 'scripts/build-tokens.mjs'), '--check'], { encoding: 'utf8' });
if (gen.status !== 0) problems.push(`generated token files are stale — run node scripts/build-tokens.mjs\n${gen.stderr.trim()}`);

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} token problem(s).`);
  process.exit(1);
}
console.log('token lint ok');
