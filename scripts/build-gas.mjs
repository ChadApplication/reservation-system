// Build the two Apps Script projects for `clasp push`:
//   build/public = gas/core + gas/shared + gas/public
//   build/admin  = gas/core + gas/shared + gas/admin
// Files are flattened with a folder prefix (core-slots.js, shared-repo.js, ...).
// Load order does not matter in Apps Script: every file only defines globals and
// resolves other namespaces lazily inside functions.
import { cpSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gas = join(root, 'gas');
const out = join(root, 'build');

const PROJECTS = { public: ['core', 'shared', 'public'], admin: ['core', 'shared', 'admin'] };

function listFiles(dir) {
  return readdirSync(dir)
    .filter((name) => !name.startsWith('.'))
    .filter((name) => statSync(join(dir, name)).isFile())
    .filter((name) => /\.(js|html|json)$/.test(name))
    .sort();
}

export function build(projects = Object.keys(PROJECTS)) {
  const result = {};
  for (const project of projects) {
    const target = join(out, project);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(target, { recursive: true });
    const files = [];
    for (const folder of PROJECTS[project]) {
      for (const name of listFiles(join(gas, folder))) {
        // The project's own files (manifest, pages) keep their names.
        const flat = folder === project ? name : `${folder}-${name}`;
        cpSync(join(gas, folder, name), join(target, flat));
        files.push(flat);
      }
    }
    result[project] = files;
  }
  return result;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = build();
  for (const [project, files] of Object.entries(result)) {
    console.log(`build/${project}: ${files.length} files`);
    for (const f of files) console.log(`  ${f}`);
  }
}
