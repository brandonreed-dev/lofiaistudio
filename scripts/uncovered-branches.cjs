// Lists the branches a coverage run did not take, per file. One-off tooling for the I-33 work.
const fs = require('fs');

const coverage = JSON.parse(fs.readFileSync('apps/server/coverage/coverage-final.json', 'utf8'));
const wanted = process.argv.slice(2);

const rows = [];
for (const [file, data] of Object.entries(coverage)) {
  const base = file.split(/[\\/]/).pop();
  if (wanted.length > 0 && !wanted.includes(base)) continue;
  const lines = [];
  let missed = 0;
  for (const [id, counts] of Object.entries(data.b)) {
    if (counts.every((count) => count > 0)) continue;
    missed += counts.filter((count) => count === 0).length;
    const map = data.branchMap[id];
    lines.push(`${map?.loc ? map.loc.start.line : '?'}:${map?.type ?? '?'}`);
  }
  if (missed > 0) rows.push({ base, missed, lines: [...new Set(lines)].sort((a, b) => parseInt(a) - parseInt(b)) });
}

rows.sort((a, b) => b.missed - a.missed);
for (const row of rows) {
  console.log(`== ${row.base} — ${row.missed} uncovered`);
  console.log(`   ${row.lines.join(' ')}`);
}
