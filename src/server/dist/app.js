import express from 'express';
import cors from 'cors';
import { createRoomsRouter } from './routes/rooms.js';
import { fetchImageFromSeaweedFS } from './services/seaweedfs.js';
export function createApp(deps) {
    const app = express();
    app.use(cors());
    app.use(express.json({ limit: '1mb' }));
    app.get('/api/health', (_req, res) => {
        res.json({ ok: true });
    });
    app.use('/api/rooms', createRoomsRouter(deps));
    app.get('/api/images/:filename', async (req, res) => {
        try {
            const upstream = await fetchImageFromSeaweedFS(req.params.filename);
            if (!upstream.ok) {
                res.status(upstream.status).json({ error: 'Image not found.' });
                return;
            }
            const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
            res.setHeader('Content-Type', contentType);
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            const arrayBuffer = await upstream.arrayBuffer();
            res.send(Buffer.from(arrayBuffer));
        }
        catch (err) {
            console.error('Failed to fetch image from SeaweedFS:', err);
            res.status(502).json({ error: 'Failed to retrieve image from storage.' });
        }
    });
    return app;
}
