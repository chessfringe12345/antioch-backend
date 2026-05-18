import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import db from '../db';
import { upload } from '../middleware/upload';

const router = Router();
const STORAGE_DIR = process.env.STORAGE_DIR || './storage';

// List / search files
router.get('/', (req: Request, res: Response) => {
  const { q, folder_id, mime_type, sort = 'created_at', order = 'desc', limit = '50', offset = '0' } = req.query as Record<string, string>;

  const allowedSorts: Record<string, string> = {
    name: 'original_name',
    size: 'size',
    created_at: 'created_at',
    mime_type: 'mime_type',
  };
  const sortCol = allowedSorts[sort] || 'created_at';
  const sortDir = order.toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (q) {
    conditions.push("original_name LIKE ?");
    params.push(`%${q}%`);
  }
  if (folder_id === 'null' || folder_id === '') {
    conditions.push("folder_id IS NULL");
  } else if (folder_id) {
    conditions.push("folder_id = ?");
    params.push(folder_id);
  }
  if (mime_type) {
    conditions.push("mime_type LIKE ?");
    params.push(`${mime_type}%`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limitVal = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const offsetVal = Math.max(parseInt(offset, 10) || 0, 0);

  const files = db.prepare(
    `SELECT id, original_name, mime_type, size, folder_id, folder_path, created_at, updated_at
     FROM files ${where} ORDER BY ${sortCol} ${sortDir} LIMIT ? OFFSET ?`
  ).all(...params, limitVal, offsetVal);

  const total = (db.prepare(`SELECT COUNT(*) as count FROM files ${where}`).get(...params) as { count: number }).count;

  res.json({ files, total, limit: limitVal, offset: offsetVal });
});

// Get file metadata
router.get('/:id', (req: Request, res: Response) => {
  const file = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id);
  if (!file) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  res.json({ file });
});

// Download a file
router.get('/:id/download', (req: Request, res: Response) => {
  const file = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!file) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  const filePath = path.resolve(STORAGE_DIR, file.stored_name as string);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File data not found on disk' });
    return;
  }

  res.download(filePath, file.original_name as string);
});

// Upload one or more files
router.post('/upload', upload.array('files'), (req: Request, res: Response) => {
  const uploadedFiles = req.files as Express.Multer.File[];
  if (!uploadedFiles || uploadedFiles.length === 0) {
    res.status(400).json({ error: 'No files uploaded' });
    return;
  }

  const { folder_id } = req.body as { folder_id?: string };

  let folderPath: string | null = null;
  if (folder_id) {
    const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(folder_id) as Record<string, unknown> | undefined;
    if (!folder) {
      // Clean up uploaded files before returning error
      for (const f of uploadedFiles) {
        fs.unlink(f.path, () => undefined);
      }
      res.status(404).json({ error: 'Folder not found' });
      return;
    }
    folderPath = folder.path as string;
  }

  const insertFile = db.prepare(
    'INSERT INTO files (id, original_name, stored_name, mime_type, size, folder_id, folder_path) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );

  const saved = db.transaction(() => {
    return uploadedFiles.map(f => {
      const id = uuidv4();
      insertFile.run(id, f.originalname, f.filename, f.mimetype, f.size, folder_id || null, folderPath);
      return { id, original_name: f.originalname, mime_type: f.mimetype, size: f.size, folder_id: folder_id || null, folder_path: folderPath };
    });
  })();

  res.status(201).json({ files: saved });
});

// Move a file to a different folder (or root)
router.patch('/:id/move', (req: Request, res: Response) => {
  const file = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id);
  if (!file) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  const { folder_id } = req.body as { folder_id?: string | null };

  let folderPath: string | null = null;
  if (folder_id) {
    const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(folder_id) as Record<string, unknown> | undefined;
    if (!folder) {
      res.status(404).json({ error: 'Folder not found' });
      return;
    }
    folderPath = folder.path as string;
  }

  db.prepare("UPDATE files SET folder_id = ?, folder_path = ?, updated_at = datetime('now') WHERE id = ?").run(folder_id || null, folderPath, req.params.id);

  const updated = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id);
  res.json({ file: updated });
});

// Rename a file
router.patch('/:id/rename', (req: Request, res: Response) => {
  const file = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id);
  if (!file) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  const { name } = req.body as { name?: string };
  if (!name || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'New name is required' });
    return;
  }

  db.prepare("UPDATE files SET original_name = ?, updated_at = datetime('now') WHERE id = ?").run(name.trim(), req.params.id);

  const updated = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id);
  res.json({ file: updated });
});

// Delete a file
router.delete('/:id', (req: Request, res: Response) => {
  const file = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!file) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  const filePath = path.resolve(STORAGE_DIR, file.stored_name as string);
  db.prepare('DELETE FROM files WHERE id = ?').run(req.params.id);

  if (fs.existsSync(filePath)) {
    fs.unlink(filePath, () => undefined);
  }

  res.json({ message: 'File deleted' });
});

export default router;
