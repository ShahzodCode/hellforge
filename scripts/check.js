// `npm run check`: syntax-checks every ES module under src/ and server/ and verifies relative imports resolve.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SRC = path.join(__dirname, '..', 'src');
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name.endsWith('.js')) files.push(p);
  }
})(SRC);
for (const f of ['room.mjs', 'worker.mjs']) files.push(path.join(__dirname, '..', 'server', f));

let failed = 0;
for (const file of files) {
  const rel = path.relative(SRC, file);
  const code = fs.readFileSync(file, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', '--input-type=module'], { input: code, stdio: ['pipe', 'ignore', 'pipe'] });
  } catch (e) {
    failed++;
    console.error(`✗ ${rel}: syntax error\n${e.stderr}`);
    continue;
  }
  for (const m of code.matchAll(/from\s+'(\.[^']+)'/g)) {
    if (!fs.existsSync(path.resolve(path.dirname(file), m[1]))) {
      failed++;
      console.error(`✗ ${rel}: missing import ${m[1]}`);
    }
  }
}
console.log(failed ? `${failed} problem(s) in ${files.length} files` : `✓ ${files.length} modules OK`);
process.exit(failed ? 1 : 0);
