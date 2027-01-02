// Vẽ icon và màn chờ từ chữ K của web (nền #009688). Có logo riêng thì đặt assets/logo.png (1024x1024) rồi chạy lại.
import { existsSync } from 'node:fs';
import { readdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const logo = path.join(root, 'assets/logo.png');
const mark = (size, scale, shape = '') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">${shape}<g transform="translate(50 50) scale(${scale}) translate(-50 -50)" fill="none" stroke="#fff" stroke-width="10"><path d="M30 18V82M73 18 34 56M44 46 75 82"/></g></svg>`);
const square = '<rect width="100" height="100" fill="#009688"/>';
const circle = '<circle cx="50" cy="50" r="50" fill="#009688"/>';
const rounded = '<rect width="100" height="100" rx="20" fill="#009688"/>';

async function image(size, scale, shape) {
  if (!existsSync(logo)) return sharp(mark(size, scale, shape)).png().toBuffer();
  const inner = Math.round(size * (shape ? 1 : 0.62));
  const art = await sharp(logo).resize(inner, inner).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: '#00000000' } }).composite([{ input: art }]).png().toBuffer();
}
async function write(file, buffer, flat) {
  const picture = sharp(buffer);
  if (flat) picture.flatten({ background: '#009688' });
  await picture.png().toFile(`${file}.tmp`);
  await rename(`${file}.tmp`, file);
}
async function resizeExisting(file, scale, shape, flat) {
  const { width } = await sharp(file).metadata();
  await write(file, await image(width, scale, shape), flat);
}

const res = path.join(root, 'android/app/src/main/res');
for (const folder of await readdir(res)) {
  const dir = path.join(res, folder);
  if (/^mipmap-.*dpi$/.test(folder)) {
    await resizeExisting(path.join(dir, 'ic_launcher.png'), 0.72, rounded);
    await resizeExisting(path.join(dir, 'ic_launcher_round.png'), 0.66, circle);
    await resizeExisting(path.join(dir, 'ic_launcher_foreground.png'), 0.46);
  }
  if (existsSync(path.join(dir, 'splash.png'))) await splash(path.join(dir, 'splash.png'));
}
async function splash(file) {
  const { width, height } = await sharp(file).metadata();
  const size = Math.round(Math.min(width, height) * 0.2);
  const art = await image(size, 0.72, rounded);
  await write(file, await sharp({ create: { width, height, channels: 3, background: '#fdfdfd' } }).composite([{ input: art }]).png().toBuffer());
}
const assets = path.join(root, 'ios/App/App/Assets.xcassets');
await resizeExisting(path.join(assets, 'AppIcon.appiconset/AppIcon-512@2x.png'), 0.72, square, true);
for (const name of await readdir(path.join(assets, 'Splash.imageset'))) if (name.endsWith('.png')) await splash(path.join(assets, 'Splash.imageset', name));
console.log('Đã tạo icon và màn chờ.');
