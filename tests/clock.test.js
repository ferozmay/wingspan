const test = require('node:test');
const assert = require('node:assert/strict');
require('../clock.js');
const { create, start, stop, pause, resume, end, setPlayers, undo, elapsed, valid } =
  globalThis.WingClock;

function reload(game) {
  const restored = JSON.parse(JSON.stringify(game));
  assert.equal(valid(restored), true);
  return restored;
}

test('default roster, separate games, immutable actions and manual handoff', () => {
  const initial = create();
  assert.deepEqual(initial.players.map(p => p.name), ['YH', 'Winnie', 'Frurt', 'JP', 'Has']);
  assert.notEqual(initial.id, create().id);
  assert.throws(() => start(initial, 'stranger', 10));
  assert.throws(() => stop(initial, 10));
  const active = start(initial, 'yh', 1000);
  assert.equal(initial.active, null);
  assert.equal(active.startedAt, 1000);
  assert.throws(() => start(active, 'yh', 1100));
  assert.throws(() => start(active, 'jp', 1100));
  assert.throws(() => undo(active));
  const idle = stop(reload(active), 301000);
  assert.equal(active.turns.length, 0);
  assert.equal(idle.turns[0].durationMs, 300000);
  assert.equal(idle.active, null);
  assert.equal(elapsed(idle, 335000), 0);
  const next = stop(start(idle, 'jp', 335000), 342500);
  assert.equal(next.startedAt, 1000);
  assert.deepEqual(next.turns.map(t => [t.playerId, t.durationMs]), [['yh', 300000], ['jp', 7500]]);
  assert.equal(valid(next), true);
});

test('pauses survive reloads, including overnight and more than one break', () => {
  const running = start(create(), 'winnie', 0);
  const tea = reload(pause(running, 7000));
  assert.equal(running.active.runningSince, 0);
  assert.equal(elapsed(tea, 66000), 7000);
  assert.throws(() => pause(tea, 8000));
  const back = resume(tea, 67000);
  assert.equal(elapsed(back, 68000), 8000);
  assert.throws(() => resume(back, 68000));
  const night = reload(pause(back, 69000));
  assert.equal(elapsed(night, 86400000), 9000);
  const morning = reload(resume(night, 86400000));
  assert.equal(elapsed(morning, 86402500), 11500);
  const finished = reload(stop(morning, 86403000));
  assert.equal(finished.turns.length, 1);
  assert.equal(finished.turns[0].durationMs, 12000);
  assert.equal(finished.turns[0].startedAt, 0);
  assert.equal(finished.turns[0].endedAt, 86403000);
});

test('idle pauses before and between turns and stopping during a break', () => {
  const initial = create();
  const before = reload(pause(initial, 10));
  assert.throws(() => start(before, 'frurt', 20));
  assert.deepEqual(resume(before, 25), initial);
  const active = start(initial, 'frurt', 100);
  const stopped = reload(stop(pause(active, 200), 100000));
  assert.equal(stopped.paused, true);
  assert.equal(stopped.turns[0].durationMs, 100);
  assert.throws(() => start(stopped, 'jp', 101000));
  assert.equal(resume(stopped, 110000).active, null);
  assert.deepEqual(pause(resume(stopped, 110000), 110001), stopped);
});

test('finish saves the running or paused turn once, undo reopens before deleting', () => {
  const active = start(create(), 'has', 50);
  const finished = reload(end(active, 550));
  assert.equal(finished.turns[0].durationMs, 500);
  assert.equal(finished.endedAt, 550);
  assert.equal(finished.active, null);
  assert.throws(() => end(finished));
  assert.throws(() => start(finished, 'yh'));
  assert.throws(() => pause(finished));
  assert.throws(() => setPlayers(finished, finished.players));
  const reopened = reload(undo(finished));
  assert.equal(reopened.endedAt, null);
  assert.equal(reopened.turns.length, 1);
  const cleared = reload(undo(reopened));
  assert.equal(cleared.turns.length, 0);
  assert.equal(cleared.startedAt, null);
  assert.throws(() => undo(cleared));
  const fromBreak = reload(end(pause(active, 130), 800));
  assert.equal(fromBreak.turns[0].durationMs, 80);
  assert.equal(fromBreak.paused, false);
});

test('remove and restore Has, rename without losing turn ownership', () => {
  const game = create();
  const four = setPlayers(game, game.players.slice(0, 4));
  assert.equal(four.players.length, 4);
  assert.throws(() => start(four, 'has', 0));
  const restored = setPlayers(four, game.players);
  const active = start(restored, 'has', 0);
  assert.throws(() => setPlayers(active, four.players));
  const complete = stop(active, 3000);
  assert.throws(() => setPlayers(complete, four.players));
  const renamed = setPlayers(complete, [...four.players, { id: 'has', name: '  Kit  ' }]);
  assert.equal(renamed.players[4].name, 'Kit');
  assert.equal(renamed.turns[0].playerId, 'has');
  assert.equal(game.players[4].name, 'Has');
  assert.throws(() => setPlayers(game, [...four.players, { id: 'has', name: 'Yh' }]));
  assert.throws(() => setPlayers(game, [...four.players, { id: 'yh', name: 'Kit' }]));
  assert.throws(() => setPlayers(game, []));
});

test('a clock moving backward cannot cause an overlap or negative time', () => {
  const active = start(create(), 'yh', 1500);
  assert.equal(elapsed(active, 500), 0);
  const idle = stop(active, 2500);
  const next = start(idle, 'jp', 1100);
  assert.equal(next.active.startedAt, 2500);
  const complete = reload(end(next, 800));
  assert.equal(complete.turns[1].durationMs, 0);
  assert.equal(complete.endedAt, 2500);
});

test('storage validation rejects corrupt, inconsistent and overlapping saves', () => {
  const first = stop(start(create(), 'jp', 100), 300);
  const active = start(first, 'yh', 350);
  const complete = stop(active, 400);
  for (const bad of [
    null, {}, [], { ...first, startedAt: 99 }, { ...first, turns: [null] },
    { ...first, players: [null] }, { ...first, players: [first.players[0]] },
    { ...first, endedAt: 299 }, { ...first, turns: [{...first.turns[0], durationMs: -1}] },
    { ...active, paused: true }, { ...active, endedAt: 600 },
    { ...active, active: { ...active.active, runningSince: 330 } },
    { ...active, active: { ...active.active, elapsedMs: Infinity } },
    { ...complete, turns: [first.turns[0], { ...complete.turns[1], startedAt: 250 }] }
  ]) assert.equal(valid(bad), false);
});
