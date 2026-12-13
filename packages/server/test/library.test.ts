// Playlists, the playlist queue across both decks, and the pads board (with export and import).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { BoardRepo } from '../src/board/repo.ts';
import { LibraryRepo } from '../src/library/repo.ts';
import { caseInsensitiveFs } from '../src/library/paths.ts';
import { tracks } from '../src/db/schema.ts';
import { QueueService } from '../src/playlists/queue.ts';
import { PlaylistRepo } from '../src/playlists/repo.ts';
import { addTrack, playbackFor, tempDb, type TestDb } from './helpers.ts';

let t: TestDb;
beforeEach(() => { t = tempDb(); });
afterEach(() => t.close());

describe('library', () => {
  it('finds a track by its path with capital Cyrillic letters; another letter case only where the system ignores it', () => {
    const repo = new LibraryRepo(t.db, 'skald-cache');
    t.db.insert(tracks).values({ id: 'cyr', sourcePath: 'D:\\Музыка\\Бордо\\Тема.flac', relDir: 'Бордо', fileSize: 1, mtimeMs: 1, title: 'Тема' }).run();
    assert.equal(repo.rowByPath('D:\\Музыка\\Бордо\\Тема.flac')?.id, 'cyr');
    // Windows and macOS ignore letter case in file names; on Linux another case is another file.
    assert.equal(repo.rowByPath('d:\\Музыка\\Бордо\\Тема.flac')?.id, caseInsensitiveFs ? 'cyr' : undefined);
    assert.equal(repo.rowByPath('D:\\Музыка\\Бордо\\Другая.flac'), undefined);
  });
});

describe('a library bigger than one SQLite statement takes (32 766 values)', () => {
  it('lists, tags and puts in a playlist 33 000 tracks', () => {
    const repo = new LibraryRepo(t.db, 'skald-cache');
    const N = 33_000;
    const ids = Array.from({ length: N }, (_, i) => `big${String(i).padStart(5, '0')}`);
    // Straight through SQLite: the same rows through Drizzle take seconds.
    const add = t.db.$client.prepare("insert into tracks (id, source_path, rel_dir, file_size, mtime_ms, title) values (?, ?, 'Большая', 1, 1, ?)");
    t.db.$client.transaction(() => { for (const id of ids) add.run(id, `C:/big/${id}.flac`, id); })();
    const tagged = repo.batch({ ids, addTags: ['Огромная'] });
    assert.equal(tagged.length, N);
    const all = repo.list();
    assert.equal(all.length, N);
    assert.ok(all.every((x) => x.tags.length === 1 && x.tags[0] === 'Огромная'));
    assert.equal(repo.batch({ ids, removeTags: ['Огромная'], kind: 'ambience' }).filter((x) => x.kind === 'ambience' && !x.tags.length).length, N);
    assert.equal(new PlaylistRepo(t.db).create('Всё подряд', ids).trackIds.length, N);
  });
});

describe('playlists', () => {
  it('keeps order, drops unknown tracks and duplicates', () => {
    const repo = new PlaylistRepo(t.db);
    const [a, b, c] = [addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const p = repo.create('Бой', [a, 'нет-такого', b, a]);
    assert.deepEqual(p.trackIds, [a, b]);
    assert.equal(repo.addTracks(p.id, [b, c], 1), 1);
    assert.deepEqual(repo.get(p.id)!.trackIds, [a, c, b]);
    repo.delete(p.id);
    assert.equal(repo.get(p.id), null);
  });
});

describe('playlist queue', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 5_000_000 }));
  afterEach(() => mock.timers.reset());

  it('plays the first track, waits on the other deck with the next, and moves on through a transition', () => {
    const env = playbackFor(t.db);
    const playlists = new PlaylistRepo(t.db);
    const queue = new QueueService(playlists, env.playback, env.repo);
    const ids = [addTrack(t.db), addTrack(t.db), addTrack(t.db)];
    const p = playlists.create('Таверна', ids);
    playlists.update(p.id, { mode: 'manual', repeat: false, shuffle: false, transitionMs: 2000 });

    queue.start(p.id);
    let v = queue.view()!;
    assert.equal(v.current?.trackId, ids[0]);
    assert.equal(v.next?.trackId, ids[1]);
    const first = env.playback.liveDeck!;
    assert.equal(env.playback.deckState(first).trackId, ids[0]);
    assert.equal(env.playback.deckState(first).loop, true, 'manual mode: the track loops until "next"');

    queue.next();
    assert.equal(env.playback.transitioning, true);
    mock.timers.tick(2200);
    v = queue.view()!;
    assert.equal(v.current?.trackId, ids[1]);
    assert.notEqual(env.playback.liveDeck, first);

    queue.next();
    mock.timers.tick(2200);
    assert.equal(queue.view()!.next, null, 'last track of a non-repeating playlist');
    queue.next();
    assert.equal(queue.view()!.finished, true);
    env.playback.hardStop();
  });

  it('an empty playlist says so', () => {
    const env = playbackFor(t.db);
    const playlists = new PlaylistRepo(t.db);
    const queue = new QueueService(playlists, env.playback, env.repo);
    const p = playlists.create('Пусто');
    assert.throws(() => queue.start(p.id), /пуст/);
  });
});

describe('pads board', () => {
  it('creates a default project, places pads and swaps them on move', () => {
    const board = new BoardRepo(t.db);
    board.ensureDefault();
    const page = board.board().projects[0]!.pages[0]!;
    const a = addTrack(t.db);
    const b = addTrack(t.db);
    const p1 = board.putPad(page.id, 0, { type: 'track', label: 'Бой', color: null, config: { trackId: a, mode: 'transition', preset: null } });
    const p2 = board.addPad(page.id, { type: 'sfx', label: 'Гром', color: '#c0574c', config: { trackId: b, volume: null, duck: null } as never });
    assert.equal(p2.slot, 1, 'first free cell');
    board.movePad(p1.id, 1);
    assert.equal(board.pad(p1.id)!.slot, 1);
    assert.equal(board.pad(p2.id)!.slot, 0);
    assert.throws(() => board.putPad(page.id, page.cols * page.rows, p1), /ячейки нет/);
  });

  it('exports a project and imports it back with its tracks found again', () => {
    const board = new BoardRepo(t.db);
    board.ensureDefault();
    const page = board.board().projects[0]!.pages[0]!;
    const a = addTrack(t.db, { title: 'Марш' });
    board.putPad(page.id, 3, { type: 'track', label: 'Марш', color: null, config: { trackId: a, mode: 'cue', preset: null } });
    const file = board.export();
    assert.equal(file.format, 'audio-deck-board');
    const res = board.import(file);
    assert.equal(res.pads, 1);
    assert.equal(res.missingTracks, 0);
    assert.equal(board.board().projects.length, 2);
  });
});
