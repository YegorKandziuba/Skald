// Who may send what: the console drives everything, the panel inside Foundry only the basic live controls.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import type { WebSocket } from 'ws';
import type { ConsoleCommand, ServerMessage } from '@skald/shared';
import { Hub } from '../src/ws/hub.ts';

class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  got: ServerMessage[] = [];
  send(data: string) { this.got.push(JSON.parse(data) as ServerMessage); }
  say(msg: unknown) { this.emit('message', Buffer.from(JSON.stringify(msg))); }
}

function connect(hub: Hub, role: 'console' | 'foundry') {
  const s = new FakeSocket();
  hub.attach(s as unknown as WebSocket);
  s.say({ type: 'hello', role });
  return s;
}

describe('commands by role', () => {
  it('Foundry may play, pause, mix, stop and press pads, but not load tracks or change settings', () => {
    const hub = new Hub('test');
    const seen: string[] = [];
    hub.handlers = { onConsoleCommand: (cmd: ConsoleCommand) => seen.push(cmd.type) };
    const gm = connect(hub, 'foundry');
    for (const msg of [
      { type: 'cmd.deck.pause', deck: 'A' },
      { type: 'cmd.transition' },
      { type: 'cmd.queue.next' },
      { type: 'cmd.hardStop' },
      { type: 'cmd.deck.load', deck: 'A', trackId: 'x' },
      { type: 'cmd.mix.settings', settings: {} },
      { type: 'cmd.pad', padId: 1 },
    ]) gm.say(msg);
    assert.deepEqual(seen, ['cmd.deck.pause', 'cmd.transition', 'cmd.queue.next', 'cmd.hardStop', 'cmd.pad']);
  });

  it('the console may send anything; a client that never said hello may send nothing', () => {
    const hub = new Hub('test');
    const seen: string[] = [];
    hub.handlers = { onConsoleCommand: (cmd: ConsoleCommand) => seen.push(cmd.type) };
    const consoleSocket = connect(hub, 'console');
    consoleSocket.say({ type: 'cmd.deck.load', deck: 'A', trackId: 'x' });
    const stranger = new FakeSocket();
    hub.attach(stranger as unknown as WebSocket);
    stranger.say({ type: 'cmd.hardStop' });
    assert.deepEqual(seen, ['cmd.deck.load']);
  });

  it('a refused command comes back to its sender as an error', () => {
    const hub = new Hub('test');
    hub.handlers = { onConsoleCommand: () => { throw new Error('Дека B пуста: загрузите в неё трек'); } };
    const gm = connect(hub, 'foundry');
    gm.say({ type: 'cmd.transition' });
    assert.deepEqual(gm.got.at(-1), { type: 'error', message: 'Дека B пуста: загрузите в неё трек' });
  });

  it('the deck state reaches both the consoles and Foundry', () => {
    const hub = new Hub('test');
    const c = connect(hub, 'console');
    const f = connect(hub, 'foundry');
    hub.broadcast({ type: 'error', message: 'x' }, 'all');
    assert.equal(c.got.at(-1)?.type, 'error');
    assert.equal(f.got.at(-1)?.type, 'error');
  });
});
