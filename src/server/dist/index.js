import 'dotenv/config';
import http from 'node:http';
import { createApp } from './app.js';
import { prisma } from './lib/prisma.js';
import { uploadImageVariantsToSeaweedFS } from './services/seaweedfs.js';
import { SocketManager } from './ws/socketManager.js';
const PORT = Number(process.env.PORT) || 3001;
const socketManager = new SocketManager();
const app = createApp({
    prisma,
    uploadImage: uploadImageVariantsToSeaweedFS,
    broadcastToRoom: (roomId, payload) => socketManager.broadcastToRoom(roomId, payload),
});
const server = http.createServer(app);
socketManager.attach(server);
server.listen(PORT, () => {
    console.log(`Chat server listening on http://localhost:${PORT} (WS at /ws)`);
});
