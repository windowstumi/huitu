import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(resolve('apps/server/package.json'));
const sharp = require('sharp');
for (const name of ['orbit', 'architecture', 'liquid']) {
  await sharp(`apps/client/src/static/${name}.svg`).png().toFile(`apps/client/src/static/${name}.png`);
}
console.log('Portable PNG preview assets generated.');
