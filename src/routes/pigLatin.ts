import { Router, Request, Response } from 'express';
import { toPigLatin } from '../utils/pigLatin';

const router = Router();

router.post('/convert', (req: Request, res: Response) => {
  const { text } = req.body as { text?: unknown };

  if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'text field is required and must be a non-empty string' });
    return;
  }

  const converted = text
    .split(/(\s+)/)
    .map(token => (/\s+/.test(token) ? token : toPigLatin(token)))
    .join('');

  res.json({ original: text, converted });
});

router.get('/convert', (req: Request, res: Response) => {
  const { text } = req.query as { text?: string };

  if (!text || !text.trim()) {
    res.status(400).json({ error: 'text query parameter is required and must be a non-empty string' });
    return;
  }

  const converted = text
    .split(/(\s+)/)
    .map(token => (/\s+/.test(token) ? token : toPigLatin(token)))
    .join('');

  res.json({ original: text, converted });
});

export default router;
