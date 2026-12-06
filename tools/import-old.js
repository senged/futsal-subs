// Usage: node tools/import-old.js private/old-artifact-dump.json private/import.json [YYYY-MM-DD]
import { readFileSync, writeFileSync } from 'node:fs';
import { fromOldArtifact } from '../src/migrate.js';
const [src, dst, date] = process.argv.slice(2);
const out = fromOldArtifact(JSON.parse(readFileSync(src, 'utf8')));
if (date) out.games.forEach(g => { if (!g.date) g.date = date; });
writeFileSync(dst, JSON.stringify(out, null, 1));
console.log(`Wrote ${dst}: ${out.team.players.length} players, ${out.games.length} game(s)`);
