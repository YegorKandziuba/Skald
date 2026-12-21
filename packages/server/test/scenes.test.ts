// Foundry scenes start their pads: at the table when the game master activates one, in a room of its own for players
// pulled to a scene that is not the active one. A scene with nothing prepared changes nothing.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { PadInput, SceneRef } from '@skald/shared';
import { BoardRepo } from '../src/board/repo.ts';
import { PadRunner } from '../src/board/pads.ts';
import { SceneDirector } from '../src/board/scenes.ts';
import { QueueService } from '../src/playlists/queue.ts';
import { PlaylistRepo } from '../src/playlists/repo.ts';
import { RoomQueues } from '../src/playlists/rooms.ts';
import { addTrack, playbackFor, tempDb, type TestDb } from './helpers.ts';

let t: TestDb;
let env: ReturnType<typeof playbackFor>;
let board: BoardRepo;
let director: SceneDirector;
let page: number;
let problems: string[];

const SCENES = [{ id: 'tavern', name: 'Таверна' }, { id: 'forest', name: 'Лес' }, { id: 'road', name: 'Дорога', playlist: 'Дорожная' }];
const at = (...ids: string[]): SceneRef[] => ids.map((id) => ({ id, name: SCENES.find((s) => s.id === id)!.name }));

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  t = tempDb();
  env = playbackFor(t.db);
  const lists = new PlaylistRepo(t.db);
  const rooms = new RoomQueues(lists, env.playback, env.repo);
  board = new BoardRepo(t.db);
  board.ensureDefault();
  page = board.board().projects[0]!.pages[0]!.id;
  const queue = new QueueService(lists, env.playback, env.repo);
  const pads = new PadRunner(board, env.repo, env.playback, queue, rooms);
  problems = [];
  director = new SceneDirector({ board, pads, playback: env.playback, queue, problem: (m) => problems.push(m) });
});
afterEach(() => {
  env.playback.hardStop();
  mock.timers.reset();
  t.close();
});

const report = (active: string | null, viewers: Record<string, string | null> = {}) => director.report('Бордо', { scenes: SCENES, active, viewers });
const add = (input: PadInput) => board.addPad(page, input);
/** What the table hears: the music on the decks and the ambience layers. */
const decks = () => env.playback.view().playing.filter((p) => p.deck).map((p) => p.trackId);
const deckSounds = () => env.playback.view().playing.filter((p) => p.deck).map((p) => p.id).sort().join();
const tableLayers = () => env.playback.view().playing.filter((p) => p.bus === 'environment' && !p.room && !p.to).map((p) => p.trackId).sort();
const sounds = (trackId: string) => env.playback.view().playing.filter((p) => p.trackId === trackId);
const rooms = () => env.playback.view().rooms;
const sceneRoom = (scene: string) => rooms().find((r) => r.scene === scene);

describe('Foundry scenes start their pads', () => {
  it('at the table when activated: its music and its ambience, its sounds once; a scene with nothing prepared changes nothing', () => {
    const [tavernSong, forestSong] = [addTrack(t.db, { title: 'Таверна' }), addTrack(t.db, { title: 'Лес' })];
    const [crowd, birds, rain] = [addTrack(t.db, { kind: 'ambience' }), addTrack(t.db, { kind: 'ambience' }), addTrack(t.db, { kind: 'ambience' })];
    const door = addTrack(t.db, { kind: 'sfx' });
    add({ type: 'track', label: 'Таверна', color: null, config: { trackId: tavernSong, mode: 'transition', preset: 'smooth', scenes: at('tavern') } });
    add({ type: 'ambience_layer', label: 'Гомон', color: null, config: { trackId: crowd, volume: 0.8, scenes: at('tavern') } });
    add({ type: 'sfx', label: 'Дверь', color: null, config: { trackId: door, duck: null, scenes: at('tavern') } });
    add({ type: 'track', label: 'Лес', color: null, config: { trackId: forestSong, mode: 'transition', preset: 'smooth', scenes: at('forest') } });
    add({ type: 'ambience_scene', label: 'Лес', color: null, config: { layers: [{ trackId: birds, volume: 1 }, { trackId: rain, volume: 0.5 }], scenes: at('forest') } });

    report('tavern');
    assert.deepEqual(decks(), [], 'the world just opened: nothing starts by itself');

    report('road');
    report('tavern');
    assert.deepEqual(decks(), [tavernSong], 'the scene’s music');
    assert.deepEqual(tableLayers(), [crowd], 'its ambience');
    assert.equal(sounds(door).length, 1, 'its sound, once');

    mock.timers.tick(5000);
    report('forest');
    mock.timers.tick(5000);
    assert.deepEqual(decks(), [forestSong], 'the music changes');
    assert.deepEqual(tableLayers(), [birds, rain].sort(), 'the tavern’s crowd fades out, the forest comes in');

    const before = deckSounds();
    report('road');
    assert.deepEqual(decks(), [forestSong], 'nothing prepared for the road: the table plays on');
    assert.deepEqual(tableLayers(), [birds, rain].sort());
    report('forest');
    assert.equal(deckSounds(), before, 'back to the forest: its music still plays, so it is not started again');

    env.playback.updateSettings({ sceneSound: false });
    report('tavern');
    assert.deepEqual(decks(), [forestSong], 'turned off: scenes start nothing');
    assert.deepEqual(problems, []);
  });

  it('a scene changes only what is prepared for it: music without ambience leaves the ambience playing', () => {
    const [song, other] = [addTrack(t.db), addTrack(t.db)];
    const wind = addTrack(t.db, { kind: 'ambience' });
    add({ type: 'track', label: 'Дорога', color: null, config: { trackId: song, mode: 'transition', preset: 'smooth', scenes: at('road') } });
    report('tavern');
    env.playback.play({ trackId: other, preset: 'smooth' });
    env.playback.play({ trackId: wind });
    report('road');
    mock.timers.tick(5000);
    assert.deepEqual(decks(), [song]);
    assert.deepEqual(tableLayers(), [wind], 'the wind the game master started plays on');
  });

  it('a player pulled to another scene hears it in a room of its own, and is back at the table on return', () => {
    const [tavernSong, forestSong] = [addTrack(t.db), addTrack(t.db)];
    const birds = addTrack(t.db, { kind: 'ambience' });
    add({ type: 'track', label: 'Таверна', color: null, config: { trackId: tavernSong, mode: 'transition', preset: 'smooth', scenes: at('tavern') } });
    add({ type: 'track', label: 'Лес', color: null, config: { trackId: forestSong, mode: 'transition', preset: 'smooth', scenes: at('forest') } });
    add({ type: 'ambience_layer', label: 'Птицы', color: null, config: { trackId: birds, volume: 1, scenes: at('forest') } });
    report('tavern', { ilya: 'tavern', masha: 'tavern', petya: 'tavern' });
    const vision = env.playback.createRoom('Видение', 'replace', ['petya']);

    report('tavern', { ilya: 'forest', masha: 'tavern', petya: 'forest' });
    const forest = sceneRoom('forest');
    assert.ok(forest, 'a room for the forest');
    assert.equal(forest.name, 'Лес');
    assert.deepEqual(forest.players, ['ilya']);
    assert.equal(rooms().find((r) => r.id === vision)?.players.join(), 'petya', 'a room the game master made is left alone');
    assert.equal(sounds(forestSong).find((p) => p.room === forest.id)?.trackId, forestSong, 'the forest’s music in its room');
    assert.equal(sounds(birds).filter((p) => p.room === forest.id).length, 1, 'and its ambience');
    assert.deepEqual(tableLayers(), [], 'the table does not get the forest');

    report('tavern', { ilya: 'forest', masha: 'forest', petya: 'forest' });
    assert.deepEqual(sceneRoom('forest')?.players.sort(), ['ilya', 'masha'], 'one room per scene');
    assert.equal(rooms().filter((r) => r.scene).length, 1);

    report('tavern', { ilya: 'road', masha: 'forest', petya: 'forest' });
    assert.deepEqual(sceneRoom('forest')?.players, ['masha'], 'nothing prepared for the road: Илья hears the table');

    report('tavern', { ilya: 'road', masha: 'tavern', petya: 'forest' });
    assert.equal(sceneRoom('forest'), undefined, 'the last one left: the room is gone');
    assert.equal(sounds(birds).length, 0, 'and its sound with it');

    // Pulled there again, then the game master activates the forest for everyone: back to the table, which plays it.
    report('tavern', { ilya: 'forest', masha: 'tavern', petya: 'tavern' });
    assert.ok(sceneRoom('forest'));
    report('forest', { ilya: 'forest', masha: 'forest', petya: 'forest' });
    mock.timers.tick(5000);
    assert.equal(sceneRoom('forest'), undefined);
    assert.deepEqual(decks(), [forestSong]);
    assert.deepEqual(tableLayers(), [birds]);

    // A player pulled to the tavern who then leaves the world takes the room away with them.
    report('forest', { ilya: 'tavern', masha: 'forest' });
    assert.deepEqual(sceneRoom('tavern')?.players, ['ilya']);
    report('forest', { masha: 'forest' });
    assert.equal(sceneRoom('tavern'), undefined);
    assert.deepEqual(problems, []);
  });

  it('says which scene could not start a pad', () => {
    add({ type: 'sfx', label: 'Гром', color: null, config: { trackId: 'nope', duck: null, scenes: at('forest') } });
    report('tavern');
    report('forest');
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /^Сцена Foundry «Лес»: Трек не найден/);
  });

  it('a pad keeps its scenes when its track changes type', () => {
    const song = addTrack(t.db);
    const pad = add({ type: 'track', label: 'Шаги', color: null, config: { trackId: song, mode: 'transition', preset: null, scenes: at('road') } });
    board.followKinds(new Map([[song, 'sfx' as const]]));
    const now = board.pad(pad.id)!;
    assert.equal(now.type, 'sfx');
    assert.deepEqual(now.config.scenes, at('road'));
    assert.deepEqual(director.padsOf('road').map((p) => p.id), [pad.id]);
  });
});
