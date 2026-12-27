// Optional offline copy. The site itself runs straight from index.html.
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name));
const source = name => read(name).toString('utf8');
const mime = {'.otf':'font/otf', '.ttf':'font/ttf', '.webp':'image/webp', '.svg':'image/svg+xml'};
const data = name => 'data:' + mime[path.extname(name)] + ';base64,' + read(name).toString('base64');

const css = source('style.css').replace(/url\((assets\/[^)]+)\)/g, (_, asset) => 'url(' + data(asset) + ')');
const js = ['clock.js','export.js','app.js'].map(source).join('\n')
  .replace('assets/fonts/Cardenio-LICENSE.txt','https://creativecommons.org/licenses/by-sa/4.0/')
  .replace('assets/fonts/Barlow-OFL.txt','https://openfontlicense.org/open-font-license-official-text/');
const credits = ['assets/fonts/Cardenio-LICENSE.txt','assets/fonts/Barlow-OFL.txt'].map(source).join('\n\n');

const html = source('index.html')
  .replace('assets/feather.svg', () => data('assets/feather.svg'))
  .replace(/  <link rel="preload".*\n/g, '')
  .replace(/  <script defer.*\n/g,'')
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>\n' + css + '</style>')
  .replace('</body>', () => '<script>\n' + js + '</script>\n' +
    '<script type="text/plain" id="font-licenses">\n' + credits + '</script>\n</body>');

const filename = process.argv[2] || 'Wingspan-Timer.html';
fs.writeFileSync(filename, html);
console.log('Created ' + filename);
