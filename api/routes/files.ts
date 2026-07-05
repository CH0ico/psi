/**
 * File utility routes.
 * GET /api/files/columns?path=<filePath> - Detect column names from data files
 */
import { Router, type Request, type Response } from 'express';
import { detectColumns } from '../services/columnsService.js';

const router = Router();

router.get('/columns', async (req: Request, res: Response): Promise<void> => {
  try {
    const filePath = req.query.path as string | undefined;

    if (!filePath || filePath.trim() === '') {
      res.status(400).json({ success: false, error: 'path query parameter is required' });
      return;
    }

    const columns = await detectColumns(filePath.trim());
    res.json({ success: true, columns });
  } catch (err: unknown) {
    const statusCode = (err as any).statusCode || 500;
    const msg = err instanceof Error ? err.message : String(err);
    res.status(statusCode).json({ success: false, error: msg });
  }
});

export default router;
