// Import of the Foundry world's playlists: the module's answer is faked, the library is a real database.
// Paths below look like those Foundry keeps: relative to its Data folder, with %20 for spaces, or a full address.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { FoundryPlaylist, ServerMessage } from '@skald/shared';
import { tracks } from '../src/db/schema.ts';
import { FoundryImport, ImportError, loose, plainPath, settingsFor } from '../src/foundry/import.ts';
import { PlaylistRepo } from '../src/playlists/repo.ts';
import type { Hub } from '../src/ws/hub.ts';
import { tempDb, type TestDb } from './helpers.ts';

let t: TestDb;
let data = '';
let lib = '';

function track(id: string, file: string, title = path.basename(file).replace(/\.[^.]+$/, '')) {
  t.db.insert(tracks).values({ id, sourcePath: file, relDir: path.basename(path.dirname(file)), fileSize: 1, mtimeMs: 1, title, durationSec: 60, kind: 'music', playback: 'loop', cacheStatus: 'ready' }).run();
}

const sound = (name: string, p: string, repeat = false) => ({ name, path: p, repeat, volume: 0.5 });
const playlist = (id: string, name: string, sounds: FoundryPlaylist['sounds'], more: Partial<FoundryPlaylist> = {}): FoundryPlaylist =>
  ({ id, name, folder: [], sort: 0, mode: 0, channel: 'music', fade: null, sounds, ...more });

/** A Foundry that answers with `world` (or stays silent). */
function fakeFoundry(world: FoundryPlaylist[] | null) {
  const client = { foundry: { world: 'Бордо', user: 'GM', version: '14' } };
  let importer: FoundryImport | null = null;
  const hub = {
    foundryClient: client,
    send(_c: unknown, msg: ServerMessage) {
      if (msg.type === 'foundry.playlists.request' && world) setTimeout(() => importer!.receive(msg.requestId, world), 5);
    },
  } as unknown as Hub;
  importer = new FoundryImport({ db: t.db, hub, playlists: new PlaylistRepo(t.db), foundryData: data, cacheFolder: 'skald-cache', sourceDirs: [lib], answerMs: 200 });
  return importer;
}

before(() => {
  t = tempDb();
  data = path.join(t.dir, 'FoundryData');
  lib = path.join(t.dir, 'Музыка');
  // The very file in Foundry's Data folder, also in the library.
  track('exact', path.join(data, 'worlds', 'bordo', 'assets', 'music', 'She Has Gone.mp3'));
  // Same file name elsewhere; two "theme.mp3" told apart by their folder.
  track('battle', path.join(lib, 'Битвы', 'battle.ogg'));
  track('tavernTheme', path.join(lib, 'Tavern', 'theme.mp3'));
  track('forestTheme', path.join(lib, 'Forest', 'theme.mp3'));
  // Another extension and spelling of the same name.
  track('longing', path.join(lib, 'Epic', 'audiomachine_longing_epic.flac'));
  // Found only by its title.
  track('rain', path.join(lib, 'Ambient', '07.flac'), 'Night of Rain');
  track('sea', path.join(lib, 'Ambient', 'Calm Sea.mp3'));
  track('own', path.join(lib, 'Ambient', 'own.flac'));
  // Sounds Foundry has on disk but the library lacks: a folder to suggest.
  for (const f of ['worlds/bordo/assets/slomannaya/music/fyrsta.ogg', 'worlds/bordo/assets/music/city/walk.ogg', 'assets/Music/Amb/rain loop.mp3']) {
    mkdirSync(path.join(data, path.dirname(f)), { recursive: true });
    writeFileSync(path.join(data, f), '');
  }
});

after(() => t.close());

describe('import of Foundry playlists', () => {
  it('reads Foundry paths as plain relative paths', () => {
    assert.equal(plainPath('assets/Music/She%20Has%20Gone.mp3'), 'assets/Music/She Has Gone.mp3');
    assert.equal(plainPath('https://assets.forge-vtt.com/abc123/music/Calm%20Sea.mp3'), 'abc123/music/Calm Sea.mp3');
    assert.equal(plainPath('/assets/100%.mp3'), 'assets/100%.mp3');
    assert.equal(loose('Audiomachine - Longing (Epic)'), loose('audiomachine_longing_epic'));
  });

  it('finds each sound the surest way it can, and says how', async () => {
    const world = [playlist('p1', 'Бордо — город', [
      sound('She Has Gone', 'worlds/bordo/assets/music/She%20Has%20Gone.mp3'),
      sound('Battle', 'assets/Music/battle.ogg'),
      sound('Theme', 'music/forest/theme.mp3'),
      sound('Audiomachine Longing (epic)', 'assets/Music/Audiomachine%20-%20Longing%20(Epic).mp3'),
      sound('Night of Rain', 'worlds/bordo/assets/music/pathways.ogg'),
      sound('Calm Sea', 'https://assets.forge-vtt.com/abc123/music/Calm%20Sea.mp3'),
      sound('Own copy', 'skald-cache/own.ogg'),
      sound('Nowhere', 'assets/Music/nowhere.mp3'),
    ])];
    const preview = await fakeFoundry(world).preview();
    assert.equal(preview.world, 'Бордо');
    const got = preview.playlists[0]!.sounds.map((s) => [s.name, s.trackId, s.how]);
    assert.deepEqual(got, [
      ['She Has Gone', 'exact', 'path'],
      ['Battle', 'battle', 'file'],
      ['Theme', 'forestTheme', 'file'],
      ['Audiomachine Longing (epic)', 'longing', 'name'],
      ['Night of Rain', 'rain', 'title'],
      ['Calm Sea', 'sea', 'file'],
      ['Own copy', 'own', 'path'],
      ['Nowhere', null, null],
    ]);
    assert.equal(preview.playlists[0]!.found, 7);
  });

  it('suggests the Foundry folders that hold sounds the library lacks', async () => {
    const world = [playlist('p1', 'Сломанная бусина', [
      sound('Fyrsta', 'worlds/bordo/assets/slomannaya/music/fyrsta.ogg'),
      sound('Walk', 'worlds/bordo/assets/music/city/walk.ogg'),
      sound('Rain', 'assets/Music/Amb/rain%20loop.mp3'),
      // Not on disk: nothing to add.
      sound('Gone', 'assets/Old/gone.mp3'),
    ])];
    const preview = await fakeFoundry(world).preview();
    assert.deepEqual(preview.suggestDirs, [path.join(data, 'assets', 'Music', 'Amb'), path.join(data, 'worlds', 'bordo', 'assets')].sort());
  });

  it('makes the chosen ones into playlists with matching settings', async () => {
    const repo = new PlaylistRepo(t.db);
    repo.create('Бой');
    const world = [
      playlist('a', 'Бой', [sound('Battle', 'x/battle.ogg', true), sound('Theme', 'forest/theme.mp3', true), sound('Battle again', 'y/battle.ogg', true)], { mode: 1, fade: 2000 }),
      playlist('b', 'Пусто', [sound('Nowhere', 'nowhere.mp3')]),
      playlist('c', 'Не выбран', [sound('Calm Sea', 'Calm%20Sea.mp3')]),
    ];
    const importer = fakeFoundry(world);
    const preview = await importer.preview();
    // In Foundry's order: by folder, then by place, then by name.
    assert.deepEqual(preview.playlists.map((p) => [p.id, p.exists, p.found]), [['a', true, 3], ['c', false, 1], ['b', false, 0]]);
    const r = await importer.import(['a', 'b']);
    assert.deepEqual(r.created.map((c) => [c.name, c.tracks, c.missing]), [['Бой', 2, 0]]);
    const made = repo.get(r.created[0]!.id)!;
    // The same track twice stays once; repeating sounds make a manual playlist; shuffled; Foundry's fade.
    assert.deepEqual(made.trackIds, ['battle', 'forestTheme']);
    assert.equal(made.mode, 'manual');
    assert.equal(made.shuffle, true);
    assert.equal(made.transitionMs, 2000);
  });

  it('puts imported playlists into folders nested like Foundry’s', async () => {
    const repo = new PlaylistRepo(t.db);
    const world = [
      playlist('f1', 'Город', [sound('Battle', 'battle.ogg')], { folder: ['Кампании', 'Бордо'] }),
      playlist('f2', 'Лес', [sound('Theme', 'forest/theme.mp3')], { folder: ['Кампании', 'Бордо'] }),
      playlist('f3', 'Вне папок', [sound('Calm Sea', 'Calm%20Sea.mp3')]),
    ];
    const r = await fakeFoundry(world).import(['f1', 'f2', 'f3']);
    const made = r.created.map((c) => repo.get(c.id)!);
    // Foundry's folder in a folder stays one inside the other.
    const top = repo.folders().find((f) => f.name === 'Кампании' && f.parentId === null);
    const folder = repo.folders().find((f) => f.name === 'Бордо' && f.parentId === top?.id);
    assert.ok(folder);
    assert.deepEqual(made.map((p) => [p.name, p.folderId]), [['Город', folder.id], ['Лес', folder.id], ['Вне папок', null]]);
  });

  it('plays sounds that do not repeat one after another', () => {
    assert.deepEqual(settingsFor(playlist('x', 'x', [sound('a', 'a.mp3'), sound('b', 'b.mp3', true)])), { mode: 'auto', shuffle: false });
  });

  it('says so when Foundry is not there or its module does not answer', async () => {
    await assert.rejects(fakeFoundry(null).preview(), (e) => e instanceof ImportError && /не ответил/.test(e.message));
    const silent = new FoundryImport({ db: t.db, hub: { foundryClient: null } as unknown as Hub, playlists: new PlaylistRepo(t.db), foundryData: '', cacheFolder: 'skald-cache', sourceDirs: [] });
    await assert.rejects(silent.preview(), (e) => e instanceof ImportError && /не подключён/.test(e.message));
  });
});
