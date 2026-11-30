import { WebSocket, WebSocketServer } from 'ws';
import type { Server as HttpServer } from 'node:http';
import { v4 as uuidv4 } from 'uuid';
import { DISPLAY_NAME_REQUIRED_ERROR, isValidDisplayName } from '../utils/validation.js';

export interface ConnectionMembership {
  connectionId: string;
  displayName: string | null;
  roomId: number | null;
  ws: WebSocket;
}

interface IncomingWsMessage {
  type: 'join' | 'leave';
  connectionId?: string;
  roomId?: number;
  displayName?: string;
}

export class SocketManager {
  private connections = new Map<string, ConnectionMembership>();
  private wss: WebSocketServer | null = null;

  attach(server: HttpServer): WebSocketServer {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws) => {
      const connectionId = uuidv4();
      this.connections.set(connectionId, {
        connectionId,
        displayName: null,
        roomId: null,
        ws,
      });

      this.send(ws, { type: 'connected', connectionId });

      ws.on('message', (raw) => {
        this.handleMessage(connectionId, raw.toString());
      });

      ws.on('close', () => {
        this.handleDisconnect(connectionId);
      });

      ws.on('error', (err) => {
        console.error(`[WS error] connectionId=${connectionId}`, err);
      });
    });

    return this.wss;
  }

  private handleMessage(socketConnectionId: string, rawData: string): void {
    const member = this.connections.get(socketConnectionId);
    if (!member) return;

    let parsed: IncomingWsMessage;
    try {
      parsed = JSON.parse(rawData) as IncomingWsMessage;
    } catch {
      this.send(member.ws, { type: 'error', message: 'Invalid JSON payload.' });
      return;
    }

    const { type, connectionId, roomId, displayName } = parsed;

    if (!connectionId || connectionId !== socketConnectionId) {
      this.send(member.ws, {
        type: 'error',
        connectionId: socketConnectionId,
        message: 'A valid connectionId is required.',
      });
      return;
    }

    if (type === 'join') {
      if (!isValidDisplayName(displayName)) {
        this.send(member.ws, {
          type: 'error',
          connectionId,
          message: DISPLAY_NAME_REQUIRED_ERROR,
        });
        return;
      }

      const parsedRoomId = Number(roomId);
      if (!Number.isInteger(parsedRoomId) || parsedRoomId <= 0) {
        this.send(member.ws, {
          type: 'error',
          connectionId,
          message: 'A valid roomId is required to join.',
        });
        return;
      }

      const cleanName = displayName.trim();
      member.displayName = cleanName;
      member.roomId = parsedRoomId;

      console.log(
        `[WS join] connectionId=${connectionId} roomId=${parsedRoomId} displayName="${cleanName}"`
      );

      this.send(member.ws, {
        type: 'joined',
        connectionId,
        roomId: parsedRoomId,
        displayName: cleanName,
      });

      this.broadcastToRoom(
        parsedRoomId,
        {
          type: 'user_joined',
          connectionId,
          roomId: parsedRoomId,
          displayName: cleanName,
        },
        connectionId
      );
      return;
    }

    if (type === 'leave') {
      const previousRoomId = member.roomId;
      const previousName = member.displayName;
      member.roomId = null;

      console.log(
        `[WS leave] connectionId=${connectionId} roomId=${previousRoomId ?? 'none'}`
      );

      this.send(member.ws, {
        type: 'left',
        connectionId,
        roomId: previousRoomId,
      });

      if (previousRoomId !== null) {
        this.broadcastToRoom(previousRoomId, {
          type: 'user_left',
          connectionId,
          roomId: previousRoomId,
          displayName: previousName,
        });
      }
      return;
    }

    this.send(member.ws, {
      type: 'error',
      connectionId,
      message: 'Unsupported WebSocket message type.',
    });
  }

  private handleDisconnect(connectionId: string): void {
    const member = this.connections.get(connectionId);
    if (!member) return;

    const { roomId, displayName } = member;
    this.connections.delete(connectionId);

    console.log(
      `[WS disconnect] connectionId=${connectionId} roomId=${roomId ?? 'none'}`
    );

    if (roomId !== null) {
      this.broadcastToRoom(roomId, {
        type: 'user_disconnected',
        connectionId,
        roomId,
        displayName,
      });
    }
  }

  broadcastToRoom(
    roomId: number,
    payload: Record<string, unknown>,
    excludeConnectionId?: string
  ): void {
    const serialized = JSON.stringify(payload);
    for (const member of this.connections.values()) {
      if (
        member.roomId === roomId &&
        member.connectionId !== excludeConnectionId &&
        member.ws.readyState === WebSocket.OPEN
      ) {
        member.ws.send(serialized);
      }
    }
  }

  getRoomMembers(roomId: number): Array<{ connectionId: string; displayName: string | null }> {
    const result: Array<{ connectionId: string; displayName: string | null }> = [];
    for (const member of this.connections.values()) {
      if (member.roomId === roomId) {
        result.push({
          connectionId: member.connectionId,
          displayName: member.displayName,
        });
      }
    }
    return result;
  }

  getMembership(connectionId: string): ConnectionMembership | undefined {
    return this.connections.get(connectionId);
  }

  private send(ws: WebSocket, payload: Record<string, unknown>): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }
}
