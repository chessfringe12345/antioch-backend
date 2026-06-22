import 'dotenv/config';
import express from 'express';
import filesRouter from './routes/files';
import foldersRouter from './routes/folders';
import pigLatinRouter from './routes/pigLatin';

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/files', filesRouter);
app.use('/folders', foldersRouter);
app.use('/pig-latin', pigLatinRouter);

app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Antioch storage server running on port ${PORT}`);
});

export default app;
