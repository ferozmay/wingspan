// Offline exports. Keep the log flat so a group can append games to a tracker.
(() => {
  'use strict';
  const DAY = 86400000;
  const pad = n => String(n).padStart(2, '0');
  const sum = numbers => numbers.reduce((total, n) => total + n, 0);

  function localStamp(ms) {
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
      `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function filename(game, extension) {
    const stamp = localStamp(game.startedAt ?? game.turns[0]?.startedAt ?? Date.now());
    return 'wingspan-' + stamp.replace(' ', '-').replaceAll(':', '') +
      (extension === 'csv' ? '.csv' : '.xlsx');
  }

  const fields = ['Game date', 'Game ID', 'Order', 'Player', 'Turn', 'Duration (seconds)', 'Started', 'Stopped', 'Turn ID'];

  function report(game) {
    const players = game.players.map(p => ({ ...p, times: [] }));
    const log = [];
    for (const t of game.turns) {
      if (!Number.isFinite(t.endedAt) || !Number.isFinite(t.durationMs)) continue;
      const p = players.find(p => p.id === t.playerId);
      if (!p) throw new Error('Missing player in saved game');
      const turn = p.times.push(t.durationMs);
      log.push({ ...t, name: p.name, turn });
    }
    const start = game.startedAt ?? log[0]?.startedAt;
    return { players, log, start };
  }

  function csvCell(value) {
    if (typeof value === 'number') return String(value);
    let text = String(value ?? '').replaceAll('\0', '');
    // Quoting alone does not keep Excel from treating a name as a formula.
    if (/^[\s\u0000-\u001f]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }

  function csv(game) {
    const { log, start } = report(game);
    const date = localStamp(start).slice(0, 10);
    const rows = log.map((t, i) => [
      date, game.id, i + 1, t.name, t.turn, t.durationMs / 1000,
      localStamp(t.startedAt), localStamp(t.endedAt), t.id
    ]);
    return '\ufeff' + [fields, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  // A small SpreadsheetML writer for these three fixed worksheets. Strings
  // always use inlineStr. Only functions below can supply a formula.
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pack = 'http://schemas.openxmlformats.org/package/2006';
  const xml = s => String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/_x[0-9a-f]{4}_/gi, s => '_x005F' + s)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const col = i => String.fromCharCode(65 + i); // At most 10 columns.
  const serial = ms => Number.isFinite(ms) ? (ms - new Date(ms).getTimezoneOffset() * 60000) / DAY + 25569 : null;
  const cell = (value, format = 0, formula) => ({ value, format, formula });
  const duration = (ms, formula) => cell(ms == null ? null : ms / DAY, 46, formula);
  const formatsPerBand = [0, 1, 46, 164, 165, 166];

  function styles() {
    const font = (color, size, bold = false, face = 'Calibri') =>
      `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="${face}"/></font>`;
    const fills = ['244E50', 'E9E1CE', '46716E', 'FEFCF6', 'F1F4ED', 'D6E7DB'];
    const fill = color => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`;
    const xf = (fontId, fillId, numFmtId = 0) =>
      `<xf xfId="0" borderId="0" fontId="${fontId}" fillId="${fillId}" numFmtId="${numFmtId}" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" indent="1" horizontal="${numFmtId ? 'right' : 'left'}"/></xf>`;
    const formats = [xf(0, 0), xf(1, 2), xf(2, 3), xf(3, 4)];
    // One set of text, count, duration, seconds, date and date-time styles per band.
    for (const fillId of [5, 6, 7]) {
      for (const f of formatsPerBand) formats.push(xf(fillId === 7 ? 4 : 0, fillId, f));
    }
    return `<styleSheet xmlns="${main}">
      <numFmts count="3"><numFmt numFmtId="164" formatCode="0.000"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/><numFmt numFmtId="166" formatCode="yyyy-mm-dd hh:mm:ss"/></numFmts>
      <fonts count="5">${font('233D3C', 11)}${font('FFFAEA', 17, false, 'Georgia')}${font('394C42', 11)}${font('FFFFFF', 11, true)}${font('244E50', 11, true)}</fonts>
      <fills count="8"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills.map(fill).join('')}</fills>
      <borders count="1"><border/></borders>
      <cellStyleXfs count="1"><xf fontId="0" fillId="0" numFmtId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="${formats.length}">${formats.join('')}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>`;
  }

  function sheet(title, subtitle, widths, headers, rows, footer, filter = false) {
    const last = col(widths.length - 1);
    const columns = widths.map((width, i) =>
      `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('');
    function row(n, values, height, style) {
      const cells = values.map(({ value, format, formula }, i) => {
        const s = style < 4 ? style : style + formatsPerBand.indexOf(format);
        const attrs = `r="${col(i)}${n}" s="${s}"`;
        if (typeof value === 'string') {
          return `<c ${attrs} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
        }
        if (value == null) return `<c ${attrs}/>`;
        return `<c ${attrs}>${formula ? '<f>' + formula + '</f>' : ''}<v>${value}</v></c>`;
      });
      return `<row r="${n}" ht="${height}" customHeight="1">${cells.join('')}</row>`;
    }
    return `<worksheet xmlns="${main}">
      <sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A4" sqref="A4"/></sheetView></sheetViews>
      <cols>${columns}</cols><sheetData>
      ${row(1, [cell(title)], 36, 1)}
      ${row(2, [cell(subtitle)], 24, 2)}
      ${row(3, headers.map(h => cell(h)), 24, 3)}
      ${rows.map((r, i) => row(i + 4, r, 22, i % 2 ? 10 : 4)).join('')}
      ${footer ? row(rows.length + 4, footer, 26, 16) : ''}
      </sheetData>
      ${filter && rows.length ? `<autoFilter ref="A3:${last}${rows.length + 3}"/>` : ''}
      <mergeCells count="2"><mergeCell ref="A1:${last}1"/><mergeCell ref="A2:${last}2"/></mergeCells>
      <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>
    </worksheet>`;
  }

  function xlsx(game) {
    const { players, log, start } = report(game);
    const n = Math.max(0, ...players.map(p => p.times.length));
    const last = col(players.length);
    const width = name => Math.min(255, Math.max(18, name.length + 6));
    const date = localStamp(start).slice(0, 10);
    const count = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
    const sub = [date, count(players.length, 'player'), count(log.length, 'completed turn')]
      .filter(Boolean).join('   •   ');
    const total = sum(log.map(t => t.durationMs));
    const range = (first, end = first) => `'By player'!${first}4:${end}${Math.max(1, n) + 3}`;

    // Cache every calculated value so previews work without a formula engine.
    function stats(name, times, ref) {
      const ms = sum(times);
      return [cell(name), cell(times.length, 1, `COUNT(${ref})`), duration(ms, `SUM(${ref})`),
        ...(!times.length ? [cell(null), cell(null), cell(null)] : [
          duration(ms / times.length, `AVERAGE(${ref})`),
          duration(Math.min(...times), `MIN(${ref})`), duration(Math.max(...times), `MAX(${ref})`)
        ])];
    }
    const names = players.map(p => p.name);
    const nameWidth = Math.max(22, ...names.map(width));
    const summary = sheet('Wingspan  /  Game summary', sub, [nameWidth, 12, 18, 18, 18, 18],
      ['Player', 'Turns', 'Total time', 'Avg. turn', 'Shortest', 'Longest'],
      players.map((p, i) => stats(p.name, p.times, range(col(i + 1)))),
      stats('All players', log.map(t => t.durationMs), range('B', last)));

    const matrix = sheet('Wingspan  /  By player', 'Turn times exclude pauses.',
      [13, ...names.map(width), 18], ['Turn', ...names, 'Total time'],
      Array.from({ length: n }, (_, i) => {
        const times = players.map(p => p.times[i]);
        return [cell(i + 1, 1), ...times.map(ms => duration(ms)),
          duration(sum(times.filter(Number.isFinite)), `SUM(B${i + 4}:${last}${i + 4})`)];
      }),
      n ? [cell('Total'), ...players.map((p, i) =>
        duration(sum(p.times), `SUM(${col(i + 1)}4:${col(i + 1)}${n + 3})`)),
        duration(total, `SUM(B4:${last}${n + 3})`)] : null);

    const detail = sheet('Wingspan  /  Turn log', 'Local start and stop times include breaks. Durations count only active play.',
      [18, 48, 12, nameWidth, 12, 25, 26, 26, 48, 18], [...fields, 'Duration'],
      log.map((t, i) => [cell(Math.floor(serial(start)), 165), cell(game.id), cell(i + 1, 1),
        cell(t.name), cell(t.turn, 1), cell(t.durationMs / 1000, 164),
        cell(serial(t.startedAt), 166), cell(serial(t.endedAt), 166), cell(t.id), duration(t.durationMs)]),
      null, true);

    const namesOfSheets = ['Summary', 'By player', 'Turn log'];
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const relationships = entries => `<Relationships xmlns="${pack}/relationships">` +
      entries.map(([kind, path], i) => `<Relationship Id="rId${i + 1}" Type="${rel}/${kind}" Target="${path}"/>`).join('') + '</Relationships>';
    return zip({
      '[Content_Types].xml': `<Types xmlns="${pack}/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/>
        <Override PartName="/xl/styles.xml" ContentType="${type}styles+xml"/>
        ${namesOfSheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}worksheet+xml"/>`).join('')}
      </Types>`,
      '_rels/.rels': relationships([['officeDocument', 'xl/workbook.xml']]),
      'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>` +
        namesOfSheets.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>',
      'xl/_rels/workbook.xml.rels': relationships([
        ...namesOfSheets.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']
      ]),
      'xl/styles.xml': styles(),
      'xl/worksheets/sheet1.xml': summary,
      'xl/worksheets/sheet2.xml': matrix,
      'xl/worksheets/sheet3.xml': detail
    });
  }

  // Store small XML files verbatim in a ZIP container. Paths are fixed ASCII.
  function zip(files) {
    const encoder = new TextEncoder();
    const entries = Object.entries(files).map(([name, body]) => ({
      path: encoder.encode(name), data: encoder.encode(body)
    }));
    const size = sum(entries.map(e => 30 + e.path.length + e.data.length));
    const directorySize = sum(entries.map(e => 46 + e.path.length));
    const bytes = new Uint8Array(size + directorySize + 22);
    const view = new DataView(bytes.buffer);
    const u16 = (at, x) => view.setUint16(at, x, true);
    const u32 = (at, x) => view.setUint32(at, x, true);
    let local = 0, dir = size;
    for (const { path, data } of entries) {
      let crc = -1;
      for (const byte of data) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
      }
      u32(local, 0x04034b50);
      u32(dir, 0x02014b50);
      u16(dir + 4, 20);
      for (const base of [local + 4, dir + 6]) {
        u16(base, 20); u16(base + 8, 33); // ZIP 2.0, DOS date Jan 1, 1980
        u32(base + 10, ~crc);
        u32(base + 14, data.length); u32(base + 18, data.length);
        u16(base + 22, path.length);
      }
      u32(dir + 42, local);
      bytes.set(path, dir + 46);
      bytes.set(path, local + 30);
      bytes.set(data, local + 30 + path.length);
      dir += 46 + path.length;
      local += 30 + path.length + data.length;
    }
    u32(dir, 0x06054b50);
    u16(dir + 8, entries.length); u16(dir + 10, entries.length);
    u32(dir + 12, directorySize); u32(dir + 16, size);
    return bytes;
  }

  globalThis.WingExport = Object.freeze({ xlsx, csv, filename });
})();
