// Timer state is plain JSON. Only button presses change it, so a sleeping tab
// or a page reload needs no background interval to keep the right time.
(() => {
  'use strict';

  const defaults = ['YH', 'Winnie', 'Frurt', 'JP', 'Has'].map(name => ({
    id: name.toLowerCase(), name
  }));
  const id = () => globalThis.crypto?.randomUUID?.() ??
    Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const timestamp = value => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;

  function check(condition, message) {
    if (!condition) throw new Error(message);
  }

  function roster(players) {
    check(Array.isArray(players) && players.length > 0 && players.length <= 5,
      'Choose between one and five players.');
    const ids = new Set();
    const names = new Set();
    const result = [];
    for (const player of players) {
      check(player && text(player.id) && !ids.has(player.id), 'Invalid player ID.');
      check(text(player.name), 'Give each player a name.');
      const name = player.name.trim();
      check(!names.has(name.toLowerCase()), 'Choose a different name for each player.');
      ids.add(player.id);
      names.add(name.toLowerCase());
      result.push({ id: player.id, name });
    }
    return result;
  }

  function create(players = defaults) {
    return {
      id: id(), startedAt: null, endedAt: null, paused: false,
      players: roster(players), turns: [], active: null
    };
  }

  function requireOpen(game) {
    check(game.endedAt === null, 'This game has ended.');
  }

  function setPlayers(game, players) {
    requireOpen(game);
    const next = roster(players);
    const ids = new Set(next.map(player => player.id));
    check(!game.active || ids.has(game.active.playerId), 'Keep the player taking a turn.');
    check(game.turns.every(turn => ids.has(turn.playerId)), 'Keep players with recorded turns.');
    return { ...game, players: next };
  }

  // A manual clock adjustment should never create negative or overlapping turns.
  function atLeast(now, floor = 0) {
    check(timestamp(now), 'Invalid time.');
    return Math.max(now, floor);
  }

  function start(game, playerId, now = Date.now()) {
    requireOpen(game);
    check(!game.paused, 'Resume the game first.');
    check(!game.active, 'Stop the current turn first.');
    check(game.players.some(p => p.id === playerId), 'Choose a player in this game.');
    const startedAt = atLeast(now, game.turns.at(-1)?.endedAt);
    return {
      ...game, startedAt: game.startedAt ?? startedAt,
      active: { playerId, startedAt, runningSince: startedAt, elapsedMs: 0 }
    };
  }

  // elapsedMs holds the sum of all intervals before the latest resume.
  function elapsed(game, now = Date.now()) {
    const turn = game.active;
    if (!turn) return 0;
    if (turn.runningSince === null) return turn.elapsedMs;
    return turn.elapsedMs + (atLeast(now, turn.runningSince) - turn.runningSince);
  }

  function pause(game, now = Date.now()) {
    requireOpen(game);
    check(!game.paused, 'The game is already paused.');
    const active = game.active && {
      ...game.active, elapsedMs: elapsed(game, now), runningSince: null
    };
    return { ...game, paused: true, active };
  }

  function resume(game, now = Date.now()) {
    requireOpen(game);
    check(game.paused, 'The game is already running.');
    const turn = game.active;
    const active = turn && { ...turn, runningSince: atLeast(now, turn.startedAt + turn.elapsedMs) };
    return { ...game, paused: false, active };
  }

  function stop(game, now = Date.now()) {
    requireOpen(game);
    check(game.active, 'Start a turn first.');
    const { playerId, startedAt, runningSince } = game.active;
    const durationMs = elapsed(game, now);
    const endedAt = atLeast(now, runningSince ?? (startedAt + durationMs));
    const turn = { id: id(), playerId, startedAt, endedAt, durationMs };
    return { ...game, active: null, turns: [...game.turns, turn] };
  }

  function end(game, now = Date.now()) {
    requireOpen(game);
    const last = game.active ? stop(game, now) : game;
    const endedAt = atLeast(now, last.turns.at(-1)?.endedAt);
    return { ...last, paused: false, endedAt };
  }

  function undo(game) {
    if (game.endedAt !== null) return { ...game, endedAt: null };
    check(!game.active, 'Stop the current turn first.');
    check(game.turns.length, 'There are no turns to undo.');
    const turns = game.turns.slice(0, -1);
    return { ...game, turns, startedAt: turns.length ? game.startedAt : null };
  }

  // Validate saved data before bringing it back into the live timer.
  function valid(game) {
    if (!game || !text(game.id) || !Array.isArray(game.turns) ||
        typeof game.paused !== 'boolean') return false;
    let players;
    try {
      players = new Set(roster(game.players).map(p => p.id));
    } catch {
      return false;
    }
    const { active, startedAt, endedAt } = game;
    if (startedAt !== (game.turns[0]?.startedAt ?? active?.startedAt ?? null)) return false;
    const seen = new Set();
    let lastEnd = 0;
    for (const turn of game.turns) {
      if (!turn || !text(turn.id) || seen.has(turn.id) || !players.has(turn.playerId) ||
          !timestamp(turn.startedAt) || turn.startedAt < lastEnd || !timestamp(turn.endedAt) ||
          !timestamp(turn.durationMs) || turn.durationMs > turn.endedAt - turn.startedAt) return false;
      seen.add(turn.id);
      lastEnd = turn.endedAt;
    }
    if (endedAt !== null) {
      return timestamp(endedAt) && endedAt >= lastEnd && !game.paused && active === null;
    }
    if (active === null) return true;
    if (!active || !players.has(active.playerId) || !timestamp(active.startedAt) ||
        active.startedAt < lastEnd || !timestamp(active.elapsedMs)) return false;
    const earliestResume = active.startedAt + active.elapsedMs;
    return timestamp(earliestResume) && (game.paused ? active.runningSince === null :
      timestamp(active.runningSince) && active.runningSince >= earliestResume);
  }

  globalThis.WingClock = Object.freeze({
    create, start, stop, pause, resume, end, setPlayers, undo, elapsed, valid
  });
})();
