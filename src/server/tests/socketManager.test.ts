import { describe, it, expect } from 'vitest';
import http from 'node:http';
import WebSocket from 'ws';
import { SocketManager } from '../src/ws/socketManager.js';

function startTestWsServer() {
  const server = http.createServer();
  const manager = new SocketManager();
  manager.attach(server);
  return new Promise<{ server: http.Server; port: number; manager: SocketManager }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, port: addr.port, manager });
    });
  });
}

function nextJson(ws: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    ws.once('message', (data) => {
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
  });
}

describe('SocketManager WebSocket membership', () => {
  it('assigns connectionId, tracks room membership on join, and clears on leave & disconnect', async () => {
    const { server, port, manager } = await startTestWsServer();

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const connectedMsg = await nextJson(ws);
    expect(connectedMsg.type).toBe('connected');
    const connectionId = connectedMsg.connectionId as string;
    expect(connectionId).toBeTruthy();

    // Join without displayName should return natural language error
    ws.send(JSON.stringify({ type: 'join', connectionId, roomId: 1, displayName: '  ' }));
    const errMsg = await nextJson(ws);
    expect(errMsg.type).toBe('error');
    expect(errMsg.message).toBe('You must type in a display name before joining a chat room.');

    // Join with valid displayName
    ws.send(JSON.stringify({ type: 'join', connectionId, roomId: 1, displayName: 'Bob' }));
    const joinedMsg = await nextJson(ws);
    expect(joinedMsg.type).toBe('joined');
    expect(joinedMsg.connectionId).toBe(connectionId);
    expect(manager.getRoomMembers(1)).toEqual([{ connectionId, displayName: 'Bob' }]);

    // Leave room
    ws.send(JSON.stringify({ type: 'leave', connectionId, roomId: 1 }));
    const leftMsg = await nextJson(ws);
    expect(leftMsg.type).toBe('left');
    expect(leftMsg.connectionId).toBe(connectionId);
    expect(manager.getRoomMembers(1)).toEqual([]);

    // Re-join then disconnect
    ws.send(JSON.stringify({ type: 'join', connectionId, roomId: 2, displayName: 'Bob' }));
    await nextJson(ws);
    expect(manager.getRoomMembers(2)).toHaveLength(1);

    await new Promise<void>((resolve) => {
      ws.once('close', () => resolve());
      ws.close();
    });
    // Give server close handler a tick
    await new Promise((r) => setTimeout(r, 30));
    expect(manager.getMembership(connectionId)).toBeUndefined();
    expect(manager.getRoomMembers(2)).toEqual([]);

    server.close();
  });
});
