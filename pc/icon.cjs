// Genera el ICO, la imagen del README y el vector Android a partir del símbolo de la interfaz.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.dirname(__dirname);
const source = fs.readFileSync(path.join(root, 'web/icons.js'), 'utf8');
const mark = source.match(/surco:\s*'<path stroke-width="([\d.]+)" d="([^"]+)"/);
if (!mark) throw Error('No se encontró el símbolo de Surco en web/icons.js');
const [, width, curve] = mark;

// La compilación de TV toma la séptima imagen (256 px) del ICO.
const sizes = [16, 24, 32, 48, 64, 128, 256];
function render({size, curve, width}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * 4;
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / 108, canvas.height / 108);
  const tile = new Path2D();
  tile.roundRect(1.5, 1.5, 105, 105, 25);
  const base = ctx.createLinearGradient(14, 0, 89, 108);
  base.addColorStop(0, '#aaa5ff');
  base.addColorStop(.4, '#5850ce');
  base.addColorStop(1, '#111039');
  ctx.fillStyle = base;
  ctx.fill(tile);
  ctx.save();
  ctx.clip(tile);
  function light(x, y, r, color) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, color);
    glow.addColorStop(1, color.slice(0, 7) + '00');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 108, 108);
  }
  light(87, 7, 69, '#ff85deac');
  light(12, 110, 72, '#44dfffe0');
  light(98, 107, 47, '#9263ffba');
  const sheen = ctx.createLinearGradient(10, 1, 45, 64);
  sheen.addColorStop(0, '#ffffff91');
  sheen.addColorStop(1, '#ffffff00');
  ctx.fillStyle = sheen;
  ctx.fill(new Path2D('M0 0H108V20Q65 13 0 69Z'));
  ctx.restore();
  const edge = ctx.createLinearGradient(22, 3, 78, 105);
  edge.addColorStop(0, '#ffffffe0');
  edge.addColorStop(.55, '#ffffff39');
  edge.addColorStop(1, '#ffffff99');
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = edge;
  ctx.stroke(tile);
  ctx.translate(54, 54);
  const scale = size <= 24 ? 3.66 : 3.42;
  ctx.scale(scale, scale);
  ctx.translate(-12, -12);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = Number(width);
  ctx.strokeStyle = '#fff';
  ctx.shadowColor = '#14104f65';
  ctx.shadowBlur = size * .13;
  ctx.shadowOffsetY = size * .06;
  ctx.stroke(new Path2D(curve));
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const dst = out.getContext('2d');
  dst.imageSmoothingQuality = 'high';
  dst.drawImage(canvas, 0, 0, size, size);
  return out.toDataURL().split(',')[1];
}

async function build() {
  const browser = await require('playwright').chromium.launch({channel:'msedge', headless:true});
  const icons = [];
  try {
    const tab = await browser.newPage();
    for (const size of sizes) {
      icons.push(Buffer.from(await tab.evaluate(render, {size, curve, width}), 'base64'));
    }
  } finally {
    await browser.close();
  }
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const p = 6 + 16 * i;
    header[p] = header[p + 1] = size % 256;
    header.writeUInt16LE(1, p + 4);
    header.writeUInt16LE(32, p + 6);
    header.writeUInt32LE(icons[i].length, p + 8);
    header.writeUInt32LE(offset, p + 12);
    offset += icons[i].length;
  });
  fs.writeFileSync(path.join(__dirname, 'surco.ico'), Buffer.concat([header, ...icons]));
  fs.writeFileSync(path.join(root, 'web/surco.png'), icons[icons.length - 1]);
  const res = path.join(root, 'android/res/drawable');
  if (fs.existsSync(res)) {
    fs.writeFileSync(path.join(res, 'icon_mark.xml'), [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<!-- Generado por pc/icon.cjs a partir de web/icons.js -->',
      '<vector xmlns:android="http://schemas.android.com/apk/res/android"',
      '    android:width="24dp" android:height="24dp"',
      '    android:viewportWidth="24" android:viewportHeight="24">',
      '    <path android:strokeColor="#FFFFFF" android:strokeWidth="' + width + '"',
      '        android:strokeLineCap="round" android:strokeLineJoin="round"',
      '        android:pathData="' + curve + '" />',
      '</vector>', ''
    ].join('\n'));
  }
}
build().catch(e => { console.error(e); process.exitCode = 1; });
