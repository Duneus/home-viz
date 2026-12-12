// Copies the runtime assets that libraries would otherwise fetch from a CDN into public/vendor/, so the app makes
// no external requests (R-04):
//   public/vendor/pdfjs/{cmaps,standard_fonts,wasm,iccs}  -> pdf.js `cMapUrl`, `standardFontDataUrl`, `wasmUrl`
//   public/vendor/draco/                                   -> three's DRACOLoader (`setDecoderPath('/vendor/draco/gltf/')`)
// Runs before `vite` and `vite build`; skips the copy when the installed versions are unchanged.

// biome-ignore lint/style/noRestrictedImports: this is a Node build script, not browser code
import fs from 'node:fs';
// biome-ignore lint/style/noRestrictedImports: Node build script
import { createRequire } from 'node:module';
// biome-ignore lint/style/noRestrictedImports: Node build script
import path from 'node:path';

const webRoot = path.resolve(import.meta.dirname, '..');
const outRoot = path.join(webRoot, 'public', 'vendor');
const require = createRequire(path.join(webRoot, 'package.json'));

/** Package root of `name`, found by walking up from its entry point (not every package exports package.json). */
function packageDir(name) {
  let dir = path.dirname(require.resolve(name));
  while (
    !fs.existsSync(path.join(dir, 'package.json')) ||
    JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name !== name
  ) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`copy-vendor: cannot locate package ${name}`);
    dir = parent;
  }
  return dir;
}

function version(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
}

const pdfjsDir = packageDir('pdfjs-dist');
const threeDir = packageDir('three');

/** [source directory, destination relative to public/vendor] */
const copies = [
  ...['cmaps', 'standard_fonts', 'wasm', 'iccs'].map((d) => [path.join(pdfjsDir, d), path.join('pdfjs', d)]),
  [path.join(threeDir, 'examples', 'jsm', 'libs', 'draco'), 'draco'],
];

const stampFile = path.join(outRoot, '.stamp');
const stamp = `pdfjs-dist ${version(pdfjsDir)}\nthree ${version(threeDir)}\n`;

const complete = copies.every(([, dest]) => fs.existsSync(path.join(outRoot, dest)));
if (complete && fs.existsSync(stampFile) && fs.readFileSync(stampFile, 'utf8') === stamp) {
  console.log('copy-vendor: public/vendor is up to date');
  process.exit(0);
}

fs.rmSync(outRoot, { recursive: true, force: true });
for (const [src, dest] of copies) {
  if (!fs.existsSync(src)) {
    console.error(`copy-vendor: ${src} not found. Run "pnpm install" in the repo root.`);
    process.exit(1);
  }
  fs.cpSync(src, path.join(outRoot, dest), { recursive: true });
}
fs.writeFileSync(stampFile, stamp);
console.log(`copy-vendor: copied ${copies.length} directories to public/vendor`);
