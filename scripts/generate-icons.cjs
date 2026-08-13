const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.whenReady().then(async () => {
  const root = path.resolve(__dirname, '..');
  const assets = path.join(root, 'assets');
  const svg = fs.readFileSync(path.join(assets, 'icon.svg'));
  const renderer = new BrowserWindow({
    show: false,
    width: 512,
    height: 512,
    frame: false,
    transparent: true,
    useContentSize: true,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  await renderer.loadURL('data:text/html,<html><body></body></html>');
  const svgUrl = `data:image/svg+xml;base64,${svg.toString('base64')}`;
  const pngUrl = await renderer.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      canvas.getContext('2d').drawImage(image, 0, 0, 512, 512);
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => reject(new Error('SVG decode failed'));
    image.src = ${JSON.stringify(svgUrl)};
  })`);
  const source = nativeImage.createFromDataURL(pngUrl);
  renderer.destroy();
  if (source.isEmpty()) throw new Error('Unable to render assets/icon.svg');

  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = sizes.map((size) => {
    const png = source.resize({ width: size, height: size, quality: 'best' }).toPNG();
    fs.writeFileSync(path.join(assets, `icon-${size}.png`), png);
    return { size, png };
  });
  fs.writeFileSync(path.join(assets, 'icon.png'), source.resize({ width: 512, height: 512, quality: 'best' }).toPNG());
  fs.writeFileSync(path.join(assets, 'tray-icon.png'), images.find((image) => image.size === 32).png);
  fs.writeFileSync(path.join(assets, 'icon.ico'), createIco(images));
  console.log(`Generated ${images.length} PNG sizes and assets/icon.ico`);
  app.quit();
}).catch((error) => {
  console.error(error);
  app.exit(1);
});

function createIco(images) {
  const headerSize = 6 + images.length * 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = headerSize;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + index * 16;
    header.writeUInt8(size === 256 ? 0 : size, entry);
    header.writeUInt8(size === 256 ? 0 : size, entry + 1);
    header.writeUInt8(0, entry + 2);
    header.writeUInt8(0, entry + 3);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}
