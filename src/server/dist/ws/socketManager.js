import { WebSocket, WebSocketServer } from 'ws';
import { v4 as uuidv4 } from 'uuid';
import { validateDisplayName } from '../utils/validation.js';
export class SocketManager {
    connections = new Map();
    wss = null;
    attach(server) {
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
    handleMessage(socketConnectionId, rawData) {
        const member = this.connections.get(socketConnectionId);
        if (!member)
            return;
        let parsed;
        try {
            parsed = JSON.parse(rawData);
        }
        catch {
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
            const nameCheck = validateDisplayName(displayName);
            if (!nameCheck.valid) {
                this.send(member.ws, {
                    type: 'error',
                    connectionId,
                    message: nameCheck.error,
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
            const cleanName = nameCheck.value;
            member.displayName = cleanName;
            member.roomId = parsedRoomId;
            console.log(`[WS join] connectionId=${connectionId} roomId=${parsedRoomId} displayName="${cleanName}"`);
            this.send(member.ws, {
                type: 'joined',
                connectionId,
                roomId: parsedRoomId,
                displayName: cleanName,
            });
            this.broadcastToRoom(parsedRoomId, {
                type: 'user_joined',
                connectionId,
                roomId: parsedRoomId,
                displayName: cleanName,
            }, connectionId);
            return;
        }
        if (type === 'leave') {
            const previousRoomId = member.roomId;
            const previousName = member.displayName;
            member.roomId = null;
            console.log(`[WS leave] connectionId=${connectionId} roomId=${previousRoomId ?? 'none'}`);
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
    handleDisconnect(connectionId) {
        const member = this.connections.get(connectionId);
        if (!member)
            return;
        const { roomId, displayName } = member;
        this.connections.delete(connectionId);
        console.log(`[WS disconnect] connectionId=${connectionId} roomId=${roomId ?? 'none'}`);
        if (roomId !== null) {
            this.broadcastToRoom(roomId, {
                type: 'user_disconnected',
                connectionId,
                roomId,
                displayName,
            });
        }
    }
    broadcastToRoom(roomId, payload, excludeConnectionId) {
        const serialized = JSON.stringify(payload);
        for (const member of this.connections.values()) {
            if (member.roomId === roomId &&
                member.connectionId !== excludeConnectionId &&
                member.ws.readyState === WebSocket.OPEN) {
                member.ws.send(serialized);
            }
        }
    }
    getRoomMembers(roomId) {
        const result = [];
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
    getMembership(connectionId) {
        return this.connections.get(connectionId);
    }
    send(ws, payload) {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(payload));
        }
    }
}
