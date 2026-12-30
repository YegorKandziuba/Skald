// The order a playlist plays in: where a shuffled one starts, and what an edit changes while it plays (it keeps its
// place, and only music ready for Foundry comes up).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { playOrder, QueueService } from '../src/playlists/queue.ts';
import { PlaylistRepo } from '../src/playlists/repo.ts';
import { addTrack, playbackFor, tempDb, type TestDb } from './helpers.ts';

let t: TestDb;
beforeEach(() => { t = tempDb(); });
afterEach(() => t.close());

function setup() {
  const { repo, playback } = playbackFor(t.db);
  const playlists = new PlaylistRepo(t.db);
  const queue = new QueueService(playlists, playback, repo);
  /** What the console does: save the new order, tell the queue. */
  const edit = (id: number, trackIds: string[]) => { playlists.setTracks(id, trackIds); queue.refresh(id); };
  const waiting = () => (['A', 'B'] as const).map((d) => playback.deckState(d)).find((d) => d.status === 'cued')?.trackId;
  return { playback, playlists, queue, edit, waiting };
}

describe('a playlist edited while it plays', () => {
  it('the track that plays is taken out of it: it plays on, and the one after it comes next, not the start of the list', () => {
    const s = setup();
    const [a, b, c, d] = [addTrack(t.db), addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const list = s.playlists.create('Поход', [a, b, c, d]);
    s.queue.start(list.id, 2);
    s.edit(list.id, [a, b, d]);
    const v = s.queue.view()!;
    assert.deepEqual([v.active, v.next?.trackId, v.total], [true, d, 3]);
    assert.equal(s.playback.deckState(s.playback.liveDeck!).trackId, c, 'still plays');
    assert.equal(s.waiting(), d);
    s.playback.hardStop();
  });

  it('the first track taken out while it plays: the new first one comes next', () => {
    const s = setup();
    const [a, b, c] = [addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const list = s.playlists.create('Поход', [a, b, c]);
    s.queue.start(list.id, 0);
    s.edit(list.id, [b, c]);
    assert.equal(s.queue.view()?.next?.trackId, b);
    assert.equal(s.waiting(), b);
    s.playback.hardStop();
  });

  it('ambience and tracks that are not ready stay out of the queue after an edit, as they do at the start', () => {
    const s = setup();
    const [a, rain, raw, b, c] = [addTrack(t.db), addTrack(t.db, { kind: 'ambience' }), addTrack(t.db, { ready: false }), addTrack(t.db), addTrack(t.db)];
    const list = s.playlists.create('Поход', [a, rain, raw]);
    s.queue.start(list.id, 0);
    assert.equal(s.queue.view()?.total, 1);
    s.edit(list.id, [a, rain, raw, b, c]);
    const v = s.queue.view()!;
    assert.deepEqual([v.total, v.current?.trackId, v.next?.trackId], [3, a, b]);
    assert.equal(s.waiting(), b);
    s.playback.hardStop();
  });
});

describe('a shuffled playlist', () => {
  const many = (n: number) => Array.from({ length: n }, () => addTrack(t.db));
  const start = (s: ReturnType<typeof setup>, id: number, index?: number) => { s.queue.start(id, index); return s.queue.view()!.current!.trackId; };

  it('starts from any of its tracks, each about as often, and plays all of them once', () => {
    const { repo } = playbackFor(t.db);
    const lists = new PlaylistRepo(t.db);
    const ids = many(4);
    lists.update(lists.create('Бой', ids).id, { shuffle: true });
    const p = lists.list()[0]!;
    const byId = new Map(ids.map((id) => [id, repo.get(id)]));
    const first = new Map(ids.map((id) => [id, 0]));
    for (let i = 0; i < 2000; i++) {
      const { order, at } = playOrder(p, undefined, (id) => byId.get(id) ?? null);
      assert.equal(at, 0);
      assert.deepEqual([...order].sort(), [...ids].sort());
      first.set(order[0]!, first.get(order[0]!)! + 1);
    }
    // 500 each on average; 400 is five standard deviations away.
    for (const n of first.values()) assert.ok(n > 400 && n < 600, `${[...first.values()]}`);
  });

  it('started again, it does not start with the track it just played', () => {
    const s = setup();
    const list = s.playlists.create('Бой', many(3));
    s.playlists.update(list.id, { shuffle: true });
    let last = start(s, list.id);
    for (let i = 0; i < 15; i++) {
      s.playback.hardStop();
      const now = start(s, list.id);
      assert.notEqual(now, last);
      last = now;
    }
    s.playback.hardStop();
  });

  it('from a chosen track it starts with that one, also the first of the list', () => {
    const s = setup();
    const ids = many(5);
    const list = s.playlists.create('Бой', ids);
    s.playlists.update(list.id, { shuffle: true });
    for (const i of [0, 3, 0, 4]) { assert.equal(start(s, list.id, i), ids[i]); s.playback.hardStop(); }
    s.playlists.update(list.id, { shuffle: false });
    assert.equal(start(s, list.id), ids[0], 'in order: from the first');
    s.playback.hardStop();
  });

  it('a chosen track that cannot play: any other one starts', () => {
    const { repo } = playbackFor(t.db);
    const lists = new PlaylistRepo(t.db);
    const [rain, a, b] = [addTrack(t.db, { kind: 'ambience' }), addTrack(t.db), addTrack(t.db)];
    lists.update(lists.create('Смесь', [rain, a, b]).id, { shuffle: true });
    const { order, at } = playOrder(lists.list()[0]!, 0, (id) => repo.get(id));
    assert.deepEqual([order.length, at, order.includes(rain)], [2, 0, false]);
  });

  it('shuffle turned on while it plays mixes what comes next; turned off, the list goes on from the track that plays', () => {
    const s = setup();
    const ids = many(8);
    const list = s.playlists.create('Бой', ids);
    start(s, list.id, 2);
    mock.method(Math, 'random', () => 0);
    try { s.playlists.update(list.id, { shuffle: true }); s.queue.refresh(list.id); } finally { mock.restoreAll(); }
    let v = s.queue.view()!;
    assert.deepEqual([v.current?.trackId, v.index, v.total], [ids[2], 0, 8]);
    assert.notEqual(v.next?.trackId, ids[3]);
    assert.equal(s.waiting(), v.next?.trackId, 'the free deck takes the new next track');
    s.playlists.update(list.id, { shuffle: false });
    s.queue.refresh(list.id);
    v = s.queue.view()!;
    assert.deepEqual([v.current?.trackId, v.index, v.next?.trackId], [ids[2], 2, ids[3]]);
    assert.equal(s.waiting(), ids[3]);
    s.playback.hardStop();
  });
});

describe('a playlist in order, moved about while it plays', () => {
  it('a track put after the one that plays comes next', () => {
    const s = setup();
    const [a, b, c, d] = [addTrack(t.db), addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const list = s.playlists.create('Поход', [a, b, c, d]);
    s.queue.start(list.id, 1);
    s.edit(list.id, [a, b, d, c]);
    assert.equal(s.queue.view()?.next?.trackId, d);
    assert.equal(s.waiting(), d);
    // The one that plays, moved to the end: the list starts over (it repeats) after it.
    s.edit(list.id, [a, d, c, b]);
    const v = s.queue.view()!;
    assert.deepEqual([v.index, v.current?.trackId, v.next?.trackId], [3, b, a]);
    s.playback.hardStop();
  });
});
