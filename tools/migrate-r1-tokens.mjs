// R1 token migration: rewrite scattered font-size / border-radius / transition
// literals in app/index.html and app/theme.css to the R1 design tokens.
// Intentionally narrow: only matches exact CSS declarations, never markup text.
import fs from 'node:fs';

const files = ['app/index.html', 'app/theme.css'];
const fontMap = {
  '12.5px': 'var(--fs1)', '12px': 'var(--fs1)',
  '13.5px': 'var(--fs2)', '13px': 'var(--fs2)',
  '14px': 'var(--fs3)', '15px': 'var(--fs3)',
  '18px': 'var(--fs4)', '19px': 'var(--fs4)',
  '21px': 'var(--fs5)', '24px': 'var(--fs5)', '26px': 'var(--fs5)',
};
// Deliberately keep 11/11.5px micro labels (icon tips, theme thumbnails, etc.)
// — they are not body text and the report's 12px floor applies to说明文字.
const radiusMap = {
  '0px': '0', '1px': 'var(--r-sm)', '2px': 'var(--r-sm)',
  '4px': 'var(--r-sm)', '5px': 'var(--r-sm)', '6px': 'var(--r-sm)',
  '7px': 'var(--r-sm)', '8px': 'var(--r-sm)', '9px': 'var(--r-sm)', '10px': 'var(--r-sm)',
  '11px': 'var(--r-md)', '12px': 'var(--r-md)', '13px': 'var(--r-md)', '14px': 'var(--r-md)',
  '16px': 'var(--r-md)', '999px': 'var(--r-pill)', '50%': '50%',
};
// Two tiers: hover/color = 160ms, state/view = 320ms. Keep stampIn / pinPulse
// animations and transform-only view transitions (they use .5s/.52s var--ease).
const durMap = {
  '.08s': 'var(--t-fast)', '.12s': 'var(--t-fast)', '.15s': 'var(--t-fast)',
  '.16s': 'var(--t-fast)', '.18s': 'var(--t-fast)', '.2s': 'var(--t-fast)',
  '.22s': 'var(--t-state)', '.24s': 'var(--t-state)', '.25s': 'var(--t-state)',
  '.28s': 'var(--t-state)', '.3s': 'var(--t-state)', '.32s': 'var(--t-state)',
};

for (const f of files) {
  let s = fs.readFileSync(f, 'utf8');
  const before = s;
  s = s.replace(/(font-size:)([0-9.]+px)/g, (m, p, v) => p + (fontMap[v] || v));
  s = s.replace(/(border-radius:)([0-9]+px|50%)/g, (m, p, v) => p + (radiusMap[v] || v));
  // Only durations inside transition declarations; leave @keyframes alone.
  s = s.replace(/(transition:[^;]*?)([0-9]*\.[0-9]+s)/g, (m, p, v) => p + (durMap[v] || v));
  // transition shorthand with multiple durations: replace every remaining literal there
  s = s.replace(/(transition:[^;]*)/g, (m, decl) => decl.replace(/([0-9]*\.[0-9]+s)/g, v => durMap[v] || v));
  if (s !== before) fs.writeFileSync(f, s);
  console.log(f, s === before ? 'unchanged' : 'migrated');
}
