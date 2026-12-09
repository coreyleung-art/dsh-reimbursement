// Assemble the plain-JS client bundle from authored fragments.
// Usage: node build.mjs
import { readFileSync, writeFileSync, statSync } from 'node:fs';

const DIR = new URL('./src/client/', import.meta.url);
const ORDER = ['00-head.js', '10-ui.js', '20-views.js', '90-tail.js'];

const missing = [];
const chunks = ORDER.map((name) => {
  try {
    return readFileSync(new URL(name, DIR), 'utf8').trimEnd() + '\n';
  } catch {
    missing.push(name);
    return '';
  }
});

if (missing.length > 0) {
  console.error('missing fragments: ' + missing.join(', '));
  process.exit(1);
}

const output = chunks.join('\n');
writeFileSync(new URL('./client.js', import.meta.url), output, 'utf8');
console.log('client.js ' + statSync(new URL('./client.js', import.meta.url)).size + ' bytes from ' + ORDER.length + ' fragments');
