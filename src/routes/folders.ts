import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../db';

const router = Router();

function buildPath(parentPath: string | null, name: string): string {
  if (!parentPath || parentPath === '/') return `/${name}`;
  return `${parentPath}/${name}`;
}

// List all folders (or children of a folder)
router.get('/', (req: Request, res: Response) => {
  const { parent_id } = req.query;

  let folders;
  if (parent_id) {
    folders = db.prepare('SELECT * FROM folders WHERE parent_id = ? ORDER BY name').all(parent_id as string);
  } else {
    folders = db.prepare('SELECT * FROM folders WHERE parent_id IS NULL ORDER BY name').all();
  }

  res.json({ folders });
});

// Get a single folder with its contents
router.get('/:id', (req: Request, res: Response) => {
  const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!folder) {
    res.status(404).json({ error: 'Folder not found' });
    return;
  }

  const subfolders = db.prepare('SELECT * FROM folders WHERE parent_id = ? ORDER BY name').all(req.params.id);
  const files = db.prepare('SELECT id, original_name, mime_type, size, folder_path, created_at FROM files WHERE folder_id = ? ORDER BY original_name').all(req.params.id);

  res.json({ folder, subfolders, files });
});

// Create a folder
router.post('/', (req: Request, res: Response) => {
  const { name, parent_id } = req.body as { name?: string; parent_id?: string };

  if (!name || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Folder name is required' });
    return;
  }

  const safeName = name.trim().replace(/[/\\?%*:|"<>]/g, '_');

  let parentPath: string | null = null;
  if (parent_id) {
    const parent = db.prepare('SELECT * FROM folders WHERE id = ?').get(parent_id) as Record<string, unknown> | undefined;
    if (!parent) {
      res.status(404).json({ error: 'Parent folder not found' });
      return;
    }
    parentPath = parent.path as string;
  }

  const folderPath = buildPath(parentPath, safeName);

  const existing = db.prepare('SELECT id FROM folders WHERE path = ?').get(folderPath);
  if (existing) {
    res.status(409).json({ error: 'A folder with that name already exists here' });
    return;
  }

  const id = uuidv4();
  db.prepare('INSERT INTO folders (id, name, parent_id, path) VALUES (?, ?, ?, ?)').run(id, safeName, parent_id || null, folderPath);

  const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(id);
  res.status(201).json({ folder });
});

// Rename a folder
router.patch('/:id', (req: Request, res: Response) => {
  const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!folder) {
    res.status(404).json({ error: 'Folder not found' });
    return;
  }

  const { name } = req.body as { name?: string };
  if (!name || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'New name is required' });
    return;
  }

  const safeName = name.trim().replace(/[/\\?%*:|"<>]/g, '_');
  const parentPath = folder.parent_id
    ? (db.prepare('SELECT path FROM folders WHERE id = ?').get(folder.parent_id as string) as Record<string, unknown>)?.path as string
    : null;

  const newPath = buildPath(parentPath, safeName);

  if (newPath !== folder.path) {
    const existing = db.prepare('SELECT id FROM folders WHERE path = ?').get(newPath);
    if (existing) {
      res.status(409).json({ error: 'A folder with that name already exists here' });
      return;
    }
  }

  const oldPath = folder.path as string;

  // Update this folder and cascade path updates to all descendants
  const updateFolderAndDescendants = db.transaction(() => {
    db.prepare('UPDATE folders SET name = ?, path = ? WHERE id = ?').run(safeName, newPath, req.params.id);
    // Update paths of all descendants by replacing the old path prefix
    const descendants = db.prepare("SELECT id, path FROM folders WHERE path LIKE ?").all(`${oldPath}/%`) as Array<{ id: string; path: string }>;
    for (const desc of descendants) {
      const updatedPath = newPath + desc.path.slice(oldPath.length);
      db.prepare('UPDATE folders SET path = ? WHERE id = ?').run(updatedPath, desc.id);
    }
    db.prepare("UPDATE files SET folder_path = ? || substr(folder_path, ?) WHERE folder_path LIKE ?").run(
      newPath,
      oldPath.length + 1,
      `${oldPath}/%`
    );
    db.prepare("UPDATE files SET folder_path = ? WHERE folder_id = ?").run(newPath, req.params.id);
  });

  updateFolderAndDescendants();

  const updated = db.prepare('SELECT * FROM folders WHERE id = ?').get(req.params.id);
  res.json({ folder: updated });
});

// Delete a folder (cascades to subfolders; files become unorganized)
router.delete('/:id', (req: Request, res: Response) => {
  const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(req.params.id);
  if (!folder) {
    res.status(404).json({ error: 'Folder not found' });
    return;
  }

  db.prepare('DELETE FROM folders WHERE id = ?').run(req.params.id);
  res.json({ message: 'Folder deleted' });
});

export default router;
