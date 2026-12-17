import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

const [sourcePath, rebuildPath, diffPath] = process.argv.slice(2);
if (!sourcePath || !rebuildPath || !diffPath) throw new Error('Usage: node capture/diff.mjs <source.png> <rebuild.png> <diff.png>');
const source = PNG.sync.read(fs.readFileSync(sourcePath));
const rebuild = PNG.sync.read(fs.readFileSync(rebuildPath));
if (source.width !== rebuild.width) throw new Error(`Image widths differ: ${source.width} vs ${rebuild.width}`);
const width = source.width;
const height = Math.max(source.height, rebuild.height);
const pad = image => {
  const out = new PNG({ width, height });
  PNG.bitblt(image, out, 0, 0, width, image.height, 0, 0);
  return out.data;
};
const diff = new PNG({ width, height });
const changed = pixelmatch(pad(source), pad(rebuild), diff.data, width, height, { threshold: 0.1 });
fs.mkdirSync(path.dirname(diffPath), { recursive: true });
fs.writeFileSync(diffPath, PNG.sync.write(diff));
let firstRow = -1;
for (let i = 0; i < diff.data.length && firstRow < 0; i += 4) if (diff.data[i] === 255 && diff.data[i + 1] === 0 && diff.data[i + 2] === 0) firstRow = Math.floor(i / 4 / width);
console.log(`${(100 * changed / (width * height)).toFixed(2)}% differ | height ${source.height} -> ${rebuild.height} | first difference y=${firstRow}`);
