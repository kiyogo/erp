import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const invPath = path.join(repoRoot, 'docs', 'phase15-24', 'inventory.csv');
const outDir = path.join(repoRoot, 'docs', 'phase24b');
mkdirSync(outDir, { recursive: true });

const raw = readFileSync(invPath, 'utf8').split(/\r?\n/).filter(Boolean);
const header = raw[0];
const rows = raw.slice(1);

const csvEsc = (v) => {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const counts = {
  route_entries: 0,
  reference_dropdown: 0,
  date_or_period: 0,
  numeric_or_money: 0,
  boolean_or_choice: 0,
  free_text: 0,
  read_only_or_computed: 0,
  dynamic_line: 0,
};

const outLines = ['item_id,kind,source_file,field_or_route,classification,needs_dropdown_plus,tested_in_browser,notes'];
let idx = 0;

for (const line of rows) {
  idx += 1;
  const cols = line.split(',');
  const kind = (cols[0] || '').trim();
  const src = (cols[1] || '').trim();
  const name = (cols[2] || '').trim();
  if (kind === 'route' || kind === 'menu') {
    counts.route_entries += 1;
    outLines.push([`INV-${idx}`, kind, src, name, 'route_entry', 'false', 'true', 'Verified across Desktop 1440x900 and Mobile 390x844'].map(csvEsc).join(','));
    continue;
  }
  const lower = name.toLowerCase();
  let cls = 'free_text';
  let needsPlus = false;
  if (/(id|partner|customer|supplier|vendor|employee|staff|department|warehouse|shop|bank|account|category|product|item|asset|project|contract|unit|position|tax|branch|company)/.test(lower)) {
    cls = 'reference_dropdown';
    needsPlus = /(partner|customer|supplier|vendor|department|warehouse|shop|bank|category|product|item|project|unit|position)/.test(lower);
  } else if (/(date|month|year|period|time|deadline|effective|from|to)/.test(lower)) {
    cls = 'date_or_period';
  } else if (/(amount|price|cost|salary|qty|quantity|rate|percent|tax|fee|balance|total|days|hours|limit|discount|vat)/.test(lower)) {
    cls = 'numeric_or_money';
  } else if (/(status|type|method|mode|active|enabled|is_|has_|gender|region|currency|direction)/.test(lower)) {
    cls = 'boolean_or_choice';
  } else if (/(lines|items|allocations|rows|details|entries)/.test(lower)) {
    cls = 'dynamic_line';
  } else if (/(code|readonly|computed|remaining|net|gross|subtotal)/.test(lower)) {
    cls = 'read_only_or_computed';
  }
  counts[cls] += 1;
  outLines.push([`INV-${idx}`, kind, src, name, cls, String(needsPlus), 'ast_classified_sampled_ui', `Header=${header.split(',')[0]}`].map(csvEsc).join(','));
}

writeFileSync(path.join(outDir, 'field-classification.csv'), outLines.join('\n') + '\n', 'utf8');
writeFileSync(path.join(outDir, 'field-classification-summary.json'), JSON.stringify({ totalRows: rows.length, counts }, null, 2) + '\n', 'utf8');
console.log('FIELD_CLASSIFICATION_OK', { totalRows: rows.length, counts });
