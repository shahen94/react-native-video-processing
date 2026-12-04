// Prints the CHANGELOG.md section for one version, for the GitHub release body.
// Prints nothing when the version has no section, so the caller can fall back.
import { readFileSync } from 'node:fs';

const version = process.argv[2];
if (!version) {
  console.error('usage: node scripts/release-notes.mjs <version>');
  process.exit(1);
}

const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
const lines = changelog.split('\n');
const start = lines.findIndex((line) => line.trim() === `## ${version}`);
if (start === -1) {
  process.exit(0);
}

const rest = lines.slice(start + 1);
const end = rest.findIndex((line) => line.startsWith('## '));
process.stdout.write(rest.slice(0, end === -1 ? undefined : end).join('\n').trim());
