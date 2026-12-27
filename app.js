(() => {
  'use strict';
  const C = WingClock;
  const $ = selector => document.querySelector(selector);
  const board = $('#board'), controls = $('#controls'), log = $('#log');
  const dialog = $('#dialog'), menu = $('#menu'), toast = $('#toast');
  const defaults = C.create().players;
  const KEY = 'wingspan.turn-timer.v1';
  const escape = value => String(value).replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[c]);
  const icon = (name, extra = '') => `<svg class="icon ${extra}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const pad = n => String(n).padStart(2,'0');
  const time = (ms, full = false) => {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600);
    return (full || h ? pad(h)+':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
  };
  // Keep clock faces numeric, but write out the units on cumulative player times.
  function playerTime(ms) {
    const seconds = Math.floor(ms / 1000);
    const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60;
    const part = (number, unit) =>
      `${number}<small><span> </span>${unit[0]}<span>${unit.slice(1)}</span></small>`;
    const hours = h ? part(h, 'hr') + ' ' : '';
    return `<span class="player-time${h ? ' with-hours' : ''}">${hours}${part(h ? pad(m) : m, 'min')} ${part(pad(seconds % 60), 'sec')}</span>`;
  }
  const precise = ms => ms < 1000 ? (ms / 1000).toFixed(2) + ' s' : time(ms);
  const duration = g => g.turns.reduce((n, t) => n + t.durationMs, 0);
  const count = n => n + (n === 1 ? ' turn' : ' turns');
  const byPlayer = (g, id) => g.turns.filter(t => t.playerId === id);
  const player = (g, id) => g.players.find(p => p.id === id);
  const date = g => new Date(g.startedAt ?? g.endedAt ?? Date.now()).toLocaleString(undefined,
    { day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit' });
  const bird = id => `data-bird="${escape(id)}"`;
  const art = '<span class="bird" aria-hidden="true"></span>';
  const btn = (action, label, symbol, style = 'outline', attrs = '') =>
    `<button type="button" class="${style}" data-action="${action}" ${attrs}>${symbol ? icon(symbol) : ''}${label}</button>`;

  let game = C.create(), archive = [], saved = null, keepInMemory = false, storageOK = true;
  let logOpen = false, lastTick = -1, totals, toastTimer;
  let selected = null, incoming = null, onDismiss = null;

  function validGame(g) {
    return C.valid(g) && g.players.every(p => defaults.some(d => d.id === p.id) &&
      p.name.length <= 40 && !/[\u0000-\u001f]/.test(p.name));
  }

  function warning(text) {
    $('#warning').hidden = !text;
    $('#warning').textContent = text;
  }

  function read(raw) {
    const file = JSON.parse(raw);
    if (!validGame(file?.game) || !Array.isArray(file.archive) ||
        file.archive.some(g => !validGame(g) || g.endedAt === null)) throw Error('Invalid saved game');
    storageOK = true;
    game = file.game;
    archive = file.archive;
    saved = raw;
  }

  // A sleeping tab may not have received a storage event yet.
  class NewerSave extends Error {}

  function persist() {
    if (keepInMemory) return;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw !== saved) {
        sync(raw);
        if (storageOK && saved === raw) throw new NewerSave('Game updated in another tab. Please repeat your action.');
        return false;
      }
      const next = JSON.stringify({game, archive});
      localStorage.setItem(KEY, next);
      saved = next;
      warning('');
    } catch (err) {
      if (err instanceof NewerSave) throw err;
      warning('Browser storage is full or unavailable. Download a game backup before closing this tab.');
      return false;
    }
    return true;
  }

  function sync(raw) {
    if (keepInMemory || raw === saved) return;
    if (raw === null) {
      saved = null;
      storageOK = false;
      render();
      warning('Saved games were cleared. This game is still open here. Download a backup to keep a copy.');
    } else {
      try {
        read(raw);
        dismiss(false);
        warning('');
        render();
        notice('Game updated in another tab.');
      } catch {
        warning('Couldn’t read the other tab’s save. Download a game backup to keep these turns.');
      }
    }
  }

  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) read(raw);
    else storageOK = persist();
  } catch {
    keepInMemory = true;
    storageOK = false;
    warning('Local save unavailable. Download a game backup before closing this tab.');
  }
  window.addEventListener('storage', e => {
    if (e.storageArea === localStorage && (e.key === KEY || e.key === null)) sync(localStorage.getItem(KEY));
  });

  function update(next, past = archive) {
    game = next;
    archive = past;
    storageOK = persist() === true;
    render();
  }

  function notice(message, undo = false) {
    clearTimeout(toastTimer);
    toast.innerHTML = `${icon('check')}<span>${escape(message)}</span>${undo ? btn('undo', 'Undo', '', '') : ''}`;
    toast.hidden = false;
    toastTimer = setTimeout(() => toast.hidden = true, undo ? 6500 : 4000);
  }

  function announce(text) { $('#announcement').textContent = text; }
  function setText(node, value) { if (node.textContent !== value) node.textContent = value; }

  function tick() {
    const elapsed = C.elapsed(game), total = totals.all + elapsed;
    // The interval only refreshes the display. Time comes from saved timestamps.
    const tickKey = [elapsed, total, totals.active + elapsed].map(ms => Math.floor(ms/1000)).join('-');
    if (tickKey === lastTick) return;
    lastTick = tickKey;
    setText($('#game-time'), time(total, true));
    if (game.active) {
      const face = $('.current .time');
      setText(face, time(elapsed));
      face.classList.toggle('hours', elapsed >= 3600000);
      $('.current .total b').innerHTML = playerTime(totals.active + elapsed);
    }
  }

  function card(p) {
    const turns = byPlayer(game,p.id);
    const total = duration({turns});
    const current = game.active?.playerId === p.id, ended = game.endedAt !== null;
    const previous = !current && !ended && turns.length > 0;
    const label = ended ? 'Total time' : current && game.paused ? 'Paused' :
      previous ? 'Turn ' + turns.length + icon('check','complete') : 'Turn ' + (turns.length+1);
    const ms = ended ? total : current ? C.elapsed(game) : turns.at(-1)?.durationMs ?? 0;
    if (current) totals.active = total;
    const main = ended ? 'View' : current ? 'Stop' : 'Start';
    const action = ended ? 'player-log' : current ? 'stop' : 'start';
    const disabled = !current && (game.active || game.paused);
    const title = disabled ? (game.paused ? 'Resume the game first' : 'Stop the current turn first') : '';
    const name = escape(p.name);
    return `<article class="card${current ? ' current':''}${game.paused?' paused':''}${ended?' done':''}" ${bird(p.id)} aria-label="${name}">
      <div class="portrait" aria-hidden="true"><span class="egg"></span>${art}</div>
      <div class="identity">
        <h2 class="name${p.name.length>8?' long':''}"><span title="${name}">${name}</span></h2>
      </div>
      <div class="face"><span class="turn">${label}</span><span class="time${ms>=3600000?' hours':''}">${ended ? playerTime(ms) : time(ms)}</span></div>
      <button class="turn-btn" data-id="${p.id}" data-action="${action}" aria-label="${ended?'View turns for '+name:main+' turn for '+name}" ${disabled?'disabled':''} title="${title}">
        ${icon(ended?'book':current?'stop':'play')}<span>${main}<span class="suffix">${ended?' turns':previous?' turn '+(turns.length+1):' turn'}</span></span>
      </button>
      <div class="total">${ended?'<span>Turns</span>':'<span>Total<span class="suffix"> time</span></span>'}<b>${ended?turns.length:playerTime(total)}</b></div>
    </article>`;
  }

  function render() {
    const prev = document.activeElement?.dataset;
    const ended = game.endedAt !== null;
    if (!game.turns.length) logOpen = false;
    totals = {all:duration(game),active:0};
    board.style.setProperty('--players',game.players.length);
    board.innerHTML = game.players.map(card).join('');
    $('#players').disabled = ended;
    controls.innerHTML = `<div class="stat" title="Time spent taking turns, excluding breaks and gaps">
        ${icon('watch')}<div><div class="stat-label">${ended?'Final time':game.paused?'Paused':'Game time'}</div>
        <span id="game-time">00:00:00</span></div></div>
      <div class="rule"></div>
      ${btn('log',count(game.turns.length)+icon('down','small'),'book','control',
        'aria-label="Turn history, '+count(game.turns.length)+'" aria-controls="log" aria-expanded="'+logOpen+'"')}
      <div class="rule"></div>
      ${ended ? btn('new','New game','plus','control primary') + btn('reopen','Reopen','undo','control') :
        btn('pause',game.paused?'Resume game':'Pause game',game.paused?'play':'pause','control pause')+
        btn('end','End game','flag','control end', game.startedAt===null?'disabled':'')}`;
    $('#storage').innerHTML = btn('about',storageOK?'Saved in this browser':'Save a backup to keep this game',storageOK?'check':'info','storage-note');
    renderLog();
    lastTick = -1;
    tick();
    if (prev?.id) board.querySelector('[data-id="'+prev.id+'"]')?.focus({preventScroll:true});
    else if (prev?.action) controls.querySelector('[data-action="'+prev.action+'"]')?.focus({preventScroll:true});
  }

  function matrix(g) {
    const columns = g.players.map(p => byPlayer(g,p.id));
    const n = Math.max(...columns.map(c => c.length));
    const last = g.turns.at(-1);
    let body = '';
    for (let i = n-1; i >= 0; --i) {
      body += `<tr><td>Turn ${i+1}</td>` + columns.map((c,j) => {
        const t = c[i];
        if (!t) return '<td class="empty">–</td>';
        const val = time(t.durationMs);
        return `<td ${bird(g.players[j].id)} title="${t.durationMs/1000} seconds"
          class="${t===last?'latest ':''}${val.length>5?'wide-dur':''}">${val}</td>`;
      }).join('')+'</tr>';
    }
    return `<div class="sheet"><table class="turn-table"><thead><tr><th>Turn</th>${g.players.map(p =>
      `<th ${bird(p.id)}>${escape(p.name)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  function renderLog() {
    log.hidden = !logOpen;
    if (!logOpen) { log.innerHTML = ''; return; }
    const undo = !game.active && game.turns.length && game.endedAt === null;
    log.innerHTML = `<div class="log-head"><h2>Turn history</h2>${undo?btn('confirm-undo','Undo last turn','undo','text-btn'):''}</div>`+
      (game.turns.length ? matrix(game) : '<p>Stop a player’s timer to record their first turn here.</p>');
  }

  function popup(title, content, wide = false, cancel = null, back = false) {
    toast.hidden = true;
    onDismiss = cancel;
    dialog.classList.toggle('wide',wide);
    dialog.innerHTML = `<div class="dialog-head">
      ${back ? btn('past','','back','icon-btn','aria-label="Back to past games"'):''}
      <h2 id="dialog-heading">${title}</h2>
      ${btn('close','','x','icon-btn close','aria-label="Close"')}</div>${content}`;
    if (!dialog.open) dialog.showModal();
    else dialog.querySelector('.close').focus({preventScroll:true});
    dialog.scrollTop = 0;
  }
  function dismiss(cancel = true) {
    const fn = onDismiss;
    onDismiss = null;
    if (dialog.open) dialog.close();
    if (cancel) fn?.();
  }
  dialog.addEventListener('cancel', e => {e.preventDefault();dismiss();});
  dialog.addEventListener('click', e => {
    if(e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dismiss();
  });
  const cancelBtn = btn('close','Cancel');
  function confirmAction(title, body, label, action, cancel = null) {
    popup(title, `<p>${body}</p><div class="bottom">${cancelBtn}${btn(action,label,'','primary')}</div>`, false, cancel);
  }

  function rosterRow(p) {
    const locked = game.active?.playerId === p.id || byPlayer(game,p.id).length > 0;
    return `<label ${bird(p.id)}>${art}
      <input type="text" required maxlength="20" autocomplete="off" autocapitalize="words"
        aria-label="Player name, ${escape(p.name)}" value="${escape(p.name)}" data-key="${p.id}">
      ${btn('remove','','minus','icon-btn','aria-label="Remove '+escape(p.name)+'" '+(locked?'data-lock disabled title="This player has turns"':''))}
    </label>`;
  }
  function rosterButtons() {
    const rows = [...dialog.querySelectorAll('.roster label')];
    dialog.querySelector('[data-action=add]').hidden = rows.length === defaults.length;
    for (const row of rows) {
      const remove = row.querySelector('button');
      remove.disabled = remove.hasAttribute('data-lock') || rows.length === 1;
    }
    dialog.querySelector('.form-error').textContent = '';
  }
  function managePlayers() {
    popup('Players', `<form id="roster">
      <p>Rename players or remove an empty seat.${game.startedAt!==null?' Players with turns stay in this game.':''}</p>
      <div class="roster">${game.players.map(rosterRow).join('')}</div>
      ${btn('add','Add player','plus','text-btn')}
      <div class="form-error" role="alert"></div>
      <div class="bottom">${cancelBtn}<button type="submit" class="primary">Save players</button></div></form>`);
    rosterButtons();
  }
  dialog.addEventListener('submit', e => {
    e.preventDefault();
    const players = [...dialog.querySelectorAll('.roster input')].map(i=>({id:i.dataset.key,name:i.value}));
    try {
      const next = C.setPlayers(game, players);
      dismiss();update(next);
    } catch(error) {dialog.querySelector('.form-error').textContent = error.message;}
  });

  function summary(g, past = false) {
    selected = g;
    const rows = g.players.map(p => {
      const turns = byPlayer(g,p.id);
      const total = duration({turns});
      return `<tr><td ${bird(p.id)}>${escape(p.name)}</td><td>${turns.length}</td>
        <td>${turns.length ? time(total / turns.length) : '–'}</td><td>${playerTime(total)}</td></tr>`;
    }).join('');
    popup(past?'Game summary':'Game complete', `<p>${date(g)} · ${count(g.turns.length)} · <b>${time(duration(g),true)}</b></p>
      <div class="sheet"><table class="summary"><thead><tr><th>Player</th><th>Turns</th><th>Average</th><th>Total</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <details><summary>Turn history</summary>${matrix(g)}</details>
      <div class="bottom">
        ${past && g !== game ? btn('delete-prompt','','trash','icon-btn','aria-label="Delete saved game" title="Delete saved game"'):''}
        ${btn('csv','CSV','download','outline')}
        ${btn('xlsx','Excel','download','outline')}
        ${past?'':btn('new','New game','plus','primary')}
      </div>`,true,null,past);
  }
  function pastGames() {
    const past = game.endedAt!==null ? [game,...archive] : archive;
    const list = past.map((g,i) => btn('review',`<span>${date(g)} · ${time(duration(g),true)}
      <small>${count(g.turns.length)} · ${g.players.map(p=>escape(p.name)).join(', ')}</small></span>${icon('next')}`,
      '','','data-idx="'+i+'"')).join('');
    popup('Past games', `<p>${past.length ? 'Finished games saved in this browser.' :
      'Finished games will appear here. You can review their turns and export them at any time.'}</p>
      <div class="archive">${list}</div>
      <div class="bottom">${btn('import','Load game backup','up','outline')}</div>`);
  }
  function about() {
    popup('Saving your game', `<p>${storageOK ?
      'This browser saves your games automatically in its local storage. Nothing is uploaded or added to your Downloads folder. Clearing site data or closing a private window can erase these saves.' :
      'Local saving is unavailable. Download a backup to keep your game.'}</p>
      <p>Pause before a break, even overnight. A running turn keeps counting when you leave. Game time adds up everyone’s turns and skips the gaps.</p>
      <p>Choose <b>Save backup</b> to download your current game as a JSON text file. Restore it here or on another device under <b>Past games → Load game backup</b>.</p>
      <details><summary>About this timer</summary><p>An unofficial fan-made companion. Wingspan was designed by Elizabeth Hargrave and published by Stonemaier Games. Original bird and wetland illustrations made for this timer.</p>
        <p>Cardenio Modern by <a href="https://nilscordes.com/" target="_blank" rel="noopener">Nils Cordes</a> (<a href="assets/fonts/Cardenio-LICENSE.txt" target="_blank" rel="noopener">CC BY-SA 4.0</a>). Barlow by the Barlow Project Authors (<a href="assets/fonts/Barlow-OFL.txt" target="_blank" rel="noopener">SIL OFL</a>).</p></details>
      <div class="bottom">${btn('import','Load backup','up')}${btn('backup','Save backup','download','primary')}</div>`);
  }

  function showMenu(open) {
    menu.hidden = !open;
    $('#export').setAttribute('aria-expanded',String(open));
    if (!open) return;
    toast.hidden = true;
    const item = (action,title,detail,symbol,disabled) =>
      btn(action,`<span>${title}<small>${detail}</small></span>`,symbol,'',disabled?'disabled':'');
    menu.innerHTML = item('xlsx','Excel workbook','Summary, players & turn log','grid',!game.turns.length) +
      item('csv','CSV file','One row per turn','download',!game.turns.length) +
      item('backup','Game backup','Resume on another device','save') +
      (game.turns.length && !game.active?'':`<p>${game.turns.length ?
        'Only completed turns go into the spreadsheet.' : 'Stop a turn to enable Excel and CSV.'}</p>`);
  }

  function download(g, kind) {
    const excel = kind === 'xlsx';
    const json = kind === 'backup';
    const snapshot = json && g.active && !g.paused ? C.pause(g) : g;
    const data = json ? JSON.stringify({format:KEY,game:snapshot},null,2) : WingExport[kind](g);
    const type = json ? 'application/json' : excel ?
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv;charset=utf-8';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([data], {type}));
    link.download = json ? WingExport.filename(g,'csv').replace('.csv','.json') : WingExport.filename(g,kind);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href),30000);
  }
  $('#import').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      if (f.size > 5 * 1024 * 1024) throw Error();
      const data = JSON.parse(await f.text());
      if (data.format !== KEY || !validGame(data.game)) throw Error();
      incoming = data.game;
      if (incoming.active && !incoming.paused) throw Error();
      const warning = (game.startedAt!==null && game.endedAt===null) || game.id===incoming.id || archive.some(g=>g.id===incoming.id) ?
        ' This will replace the current game or an earlier copy with the same ID. Save a backup first if needed.' : '';
      confirmAction('Load backup?', `${incoming.players.map(p=>escape(p.name)).join(', ')} · ${count(incoming.turns.length)} · ${time(duration(incoming)+C.elapsed(incoming),true)}.${warning}`,'Load game','load');
    } catch {
      incoming = null;
      popup('Couldn’t load game','<p>Choose a JSON file downloaded with Export → Game backup.</p>');
    }
  });

  function nextGame(next) {
    const past = game.endedAt !== null && game.id !== next.id ? [game,...archive] : archive;
    dismiss(false);
    logOpen = false;
    update(next,past.filter(g=>g.id!==next.id));
    window.scrollTo(0,0);
  }

  function execute(action, target) {
    switch (action) {
      case 'start':
        toast.hidden = true;
        update(C.start(game,target.dataset.id));
        announce(player(game,game.active.playerId).name+' started a turn.');
        break;
      case 'stop': {
        const id = game.active.playerId;
        const name = player(game,id).name;
        update(C.stop(game));
        notice(`${name} · Turn ${byPlayer(game,id).length} · ${precise(game.turns.at(-1).durationMs)}`,true);
        break;
      }
      case 'pause':
        toast.hidden = true;
        update(game.paused ? C.resume(game) : C.pause(game));
        announce(game.paused?'Game paused.':'Game resumed.');
        break;
      case 'log':
        toast.hidden = true;
        logOpen = !logOpen;
        target.setAttribute('aria-expanded',String(logOpen));
        renderLog();
        if (logOpen) log.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
        break;
      case 'confirm-undo': {
        const t = game.turns.at(-1);
        confirmAction('Undo last turn?', `Remove ${escape(player(game,t.playerId).name)}’s last turn (${precise(t.durationMs)}) from the game?`,'Undo turn','undo');
        break;
      }
      case 'undo':
        dismiss(); update(C.undo(game));
        notice('Last turn removed.');
        break;
      case 'end': {
        const wasRunning = !game.paused && game.active;
        if (wasRunning) update(C.pause(game));
        const detail = game.active ? `${escape(player(game,game.active.playerId).name)}’s current turn will be saved at ${precise(C.elapsed(game))}. ` : '';
        confirmAction('End this game?',detail+'You can review the totals and download your results.','End game','finish',
          wasRunning ? () => update(C.resume(game)) : null);
        break;
      }
      case 'finish': dismiss(false);update(C.end(game));summary(game);break;
      case 'new': nextGame(C.create(game.players));break;
      case 'reopen': update(C.undo(game));notice('Game reopened.');break;
      case 'players': managePlayers();break;
      case 'remove': target.closest('label').remove();rosterButtons();break;
      case 'add': {
        const p = defaults.find(d=>!dialog.querySelector('[data-key="'+d.id+'"]'));
        $('.roster').insertAdjacentHTML('beforeend',rosterRow(p));rosterButtons();
        $('.roster label:last-child input').select(); break;
      }
      case 'about': about();break;
      case 'close': dismiss();break;
      case 'player-log': {
        const p = player(game,target.dataset.id);
        const turns = byPlayer(game,p.id);
        const rows = turns.map((t,i) => '<tr><td>Turn '+(i+1)+'</td><td>'+time(t.durationMs)+'</td></tr>').join('');
        popup(escape(p.name)+' · '+count(turns.length),
          '<p>Total time '+playerTime(duration({turns}))+'</p><table class="summary"><tbody>'+rows+'</tbody></table>'+
          '<div class="bottom">'+btn('summary','Game summary','book','primary')+'</div>');
        break;
      }
      case 'summary': summary(game);break;
      case 'past': pastGames();break;
      case 'review': summary((game.endedAt!==null?[game,...archive]:archive)[target.dataset.idx],true);break;
      case 'delete-prompt':
        confirmAction('Delete saved game?',`Remove the game from ${date(selected)} and all ${count(selected.turns.length)} from this browser? This cannot be undone.`,'Delete game','delete',()=>summary(selected,true));break;
      case 'delete': update(game, archive.filter(g=>g!==selected));pastGames();break;
      case 'export':
        showMenu(menu.hidden);
        if (!menu.hidden && target.matches(':focus-visible')) menu.querySelector('button:enabled')?.focus();
        break;
      case 'csv': case 'xlsx': download(dialog.open ? selected : game, action);break;
      case 'backup':download(game,'backup');break;
      case 'import':$('#import').click();break;
      case 'load':nextGame(incoming);notice('Backup loaded.');incoming=null;break;
    }
  }
  document.addEventListener('click',e=>{
    const target = e.target.closest('button[data-action]');
    const action = target?.dataset.action;
    if (action!=='export') showMenu(false);
    if (!action || target.disabled) return;
    try { execute(action,target); }
    catch(error) { warning(error.message || 'Unable to complete that action.'); }
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && !menu.hidden) { showMenu(false);$('#export').focus(); }
  });
  document.addEventListener('focusin',e=>{
    if (!menu.hidden && !e.target.closest('.nav-right')) showMenu(false);
  });
  render();
  setInterval(()=>{ if(!document.hidden && game.active && !game.paused) tick(); }, 125);
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden) tick(); });
})();
