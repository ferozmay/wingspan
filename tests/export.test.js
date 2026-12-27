const test = require('node:test');
const assert = require('node:assert/strict');
require('../clock.js');
require('../export.js');
const { create, start, stop, pause, resume } = globalThis.WingClock;
const { filename, csv, xlsx } = globalThis.WingExport;

function inProgress() {
  const t = new Date(2026, 2, 5, 23, 59, 50).getTime();
  const tea = pause(start(create(), 'yh', t), t + 2000);
  const first = stop(resume(tea, t + 60000), t + 61250);
  const second = stop(start(first, 'jp', t + 62000), t + 62000);
  const third = stop(start(second, 'yh', t + 63000), t + 363000);
  return start(third, 'has', t + 370000);
}

test('CSV has one appendable row per completed turn and excludes paused time', () => {
  const game = inProgress();
  const rows = csv(game).trimEnd().split('\r\n');
  assert.equal(rows.length, 4);
  assert.ok(rows[0].startsWith('\ufeff"Game date","Game ID"'));
  assert.equal(rows[1], `"2026-03-05","${game.id}",1,"YH",1,3.25,"2026-03-05 23:59:50","2026-03-06 00:00:51","${game.turns[0].id}"`);
  assert.ok(rows[2].includes(',2,"JP",1,0,'));
  assert.ok(rows[3].includes(',3,"YH",2,300,'));
  assert.equal(filename(game, 'csv'), 'wingspan-2026-03-05-235950.csv');
  assert.equal(filename(game, 'xlsx'), 'wingspan-2026-03-05-235950.xlsx');
});

// Read the uncompressed ZIP entries without adding dependencies to the app.
function files(game) {
  const output = xlsx(game);
  assert.ok(output instanceof Uint8Array);
  const bytes = Buffer.from(output);
  const entries = {};
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const size = bytes.readUInt32LE(offset + 18);
    const start = offset + 30;
    const data = start + bytes.readUInt16LE(offset + 26);
    entries[bytes.toString('utf8', start, data)] = bytes.toString('utf8', data, data + size);
    offset = data + size;
  }
  assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length - 12), Object.keys(entries).length);
  return entries;
}

test('XLSX stores elapsed days, numeric seconds, player turns and cached totals', () => {
  const game = inProgress();
  const before = JSON.stringify(game);
  const data = files(game);
  assert.equal(JSON.stringify(game), before);
  assert.match(data['xl/workbook.xml'], /name="Summary".*name="By player".*name="Turn log"/);
  const [summary, matrix, log] = [1, 2, 3].map(i => data[`xl/worksheets/sheet${i}.xml`]);
  assert.ok(summary.includes(`<f>SUM('By player'!B4:B5)</f><v>${303250 / 86400000}</v>`));
  assert.ok(summary.includes("<f>COUNT('By player'!B4:F5)</f><v>3</v>"));
  assert.ok(matrix.includes(`<v>${300000 / 86400000}</v>`));
  assert.match(matrix, /<c r="C5" s="\d+"\/>/); // No second turn for Winnie.
  assert.match(log, /<c r="F4" s="\d+"><v>3\.25<\/v>/);
  assert.ok(log.includes('<autoFilter ref="A3:J6"/>'));
  assert.ok(!log.includes('Has'));
});

test('names are escaped as text in both formats', () => {
  const game = inProgress();
  game.players[0].name = ' =1+2,"R&D"<飛>';
  const row = csv(game).split('\r\n')[1];
  assert.ok(row.includes(`"' =1+2,""R&D""<飛>"`));
  const log = files(game)['xl/worksheets/sheet3.xml'];
  assert.ok(log.includes('t="inlineStr"><is><t xml:space="preserve"> =1+2,"R&amp;D"&lt;飛&gt;</t>'));
});

test('empty games produce headers only and valid summary formulas', () => {
  const empty = create();
  assert.equal(csv(empty).trimEnd().split('\r\n').length, 1);
  const data = files(empty);
  assert.ok(!Object.values(data).join('').match(/NaN|Infinity|#REF!/));
  assert.ok(!data['xl/worksheets/sheet3.xml'].includes('<autoFilter'));
});
