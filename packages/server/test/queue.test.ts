// A playlist edited while it plays: it keeps its place, and only music ready for Foundry comes up.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { QueueService } from '../src/playlists/queue.ts';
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
