// Generates every icon from the logo. If assets/logo.png (the original artwork) exists it is
// used as the source of truth; otherwise the vector redraw in assets/*.svg is used.
import { existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const out = 'assets/icons';
mkdirSync(out, { recursive: true });

const appIconSource = existsSync('assets/logo.png') ? 'assets/logo.png' : 'assets/app-icon.svg';
await sharp(appIconSource, { density: 384 })
  .resize(1024, 1024)
  .png()
  .toFile(`${out}/icon-1024.png`);
for (const size of [16, 32, 48, 64, 128, 256, 512]) {
  await sharp(`${out}/icon-1024.png`).resize(size, size).png().toFile(`${out}/icon-${size}.png`);
}

// macOS menu-bar template icon (black + alpha; macOS tints it) and a colour tray icon for Windows.
await sharp('assets/tray-template.svg', { density: 384 })
  .resize(44, 44)
  .png()
  .toFile(`${out}/tray-template@2x.png`);
await sharp('assets/tray-template.svg', { density: 384 })
  .resize(22, 22)
  .png()
  .toFile(`${out}/tray-template.png`);
await sharp(`${out}/icon-1024.png`).resize(32, 32).png().toFile(`${out}/tray.png`);

// Web: favicon + PWA icons + splash.
const web = 'apps/web/public';
mkdirSync(`${web}/icons`, { recursive: true });
await sharp(`${out}/icon-1024.png`).resize(32, 32).png().toFile(`${web}/favicon.png`);
for (const size of [192, 512])
  await sharp(`${out}/icon-1024.png`)
    .resize(size, size)
    .png()
    .toFile(`${web}/icons/icon-${size}.png`);
await sharp('assets/logo.svg', { density: 144 })
  .resize(512, 512)
  .extend({ top: 784, bottom: 784, left: 268, right: 268, background: '#000' })
  .png()
  .toFile(`${web}/icons/splash.png`);

// Desktop: Tauri generates .icns / .ico / Windows Store PNGs from the 1024 source.
if (existsSync('apps/desktop/src-tauri')) {
  execFileSync(
    'pnpm',
    [
      '--filter',
      '@heuleum/desktop',
      'exec',
      'tauri',
      'icon',
      '../../assets/icons/icon-1024.png',
      '-o',
      'src-tauri/icons',
    ],
    { stdio: 'inherit' },
  );
}
console.log('Icons generated.');
