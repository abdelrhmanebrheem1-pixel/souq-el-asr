import sharp from 'sharp';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
const source = 'public/icons/app-icon.svg';
const root = 'android/app/src/main/res';
const sizes = { mdpi:48, hdpi:72, xhdpi:96, xxhdpi:144, xxxhdpi:192 };
for (const [density,size] of Object.entries(sizes)) {
  const dir = join(root, 'mipmap-' + density);
  await mkdir(dir,{recursive:true});
  const png = await sharp(source).resize(size,size).png().toBuffer();
  await writeFile(join(dir,'ic_launcher.png'),png);
  await writeFile(join(dir,'ic_launcher_round.png'),png);
}
// Remove adaptive XML overrides so Android consistently uses the branded raster icon.
for (const name of ['mipmap-anydpi-v26/ic_launcher.xml','mipmap-anydpi-v26/ic_launcher_round.xml']) {
  await rm(join(root,name),{force:true});
}
console.log('Generated branded launcher icons for all Android densities.');
