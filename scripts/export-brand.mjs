// Rasterize the SVG masters; no text/font rendering is needed at export time.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
const brand = new URL('../frontend/public-site/public/brand/', import.meta.url);
for (const kind of ['mark', 'wordmark']) {
  for (const variant of ['color', 'black', 'white']) {
    const base = new URL(`srnc-${kind}-${variant}`, brand);
    await sharp(fileURLToPath(`${base}.svg`), { density: 300 })
      .resize({ width: kind === 'mark' ? 512 : 1200 })
      .png().toFile(fileURLToPath(`${base}.png`));
  }
}
