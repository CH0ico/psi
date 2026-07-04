/**
 * PSI task routes.
 * POST   /api/tasks                          - Create and start a PSI task
 * GET    /api/tasks                          - List tasks (supports ?status=xxx)
 * GET    /api/tasks/:id                      - Get task details
 * GET    /api/tasks/:id/log                  - Get task log (supports ?tail=N)
 * GET    /api/tasks/:id/files/:filename       - Download task output file
 * GET    /api/tasks/:id/files/:filename/preview - Preview file content (txt/json)
 * DELETE /api/tasks/:id                      - Delete a single task
 * DELETE /api/tasks                          - Delete all tasks
 */
import { Router, type Request, type Response } from 'express'
import fs from 'fs'
import path from 'path'
import * as taskService from '../services/taskService.js'
import { executeTask, getProtocolRecommendations } from '../services/executor.js'

const router = Router()

/**
 * POST /api/tasks
 * Create and start a PSI task.
 */
router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const { leftFile, rightFile, keyColumns, labelColumn, operation, engine, peerCount, role, host, port, autoPeer } = req.body

    if (!leftFile) {
      res.status(400).json({ success: false, error: 'leftFile is required' })
      return
    }
    if (!keyColumns || !Array.isArray(keyColumns) || keyColumns.length === 0) {
      res.status(400).json({ success: false, error: 'keyColumns is required and must be a non-empty array' })
      return
    }

    const meta = taskService.createTask({
      leftFile,
      rightFile,
      keyColumns,
      labelColumn,
      operation,
      engine,
      peerCount,
      role,
      host,
      port,
      autoPeer,
    })

    // Start execution asynchronously (do not await)
    executeTask(meta.taskId).catch((err) => {
      console.error(`Unhandled error in task ${meta.taskId}:`, err)
    })

    res.status(201).json({
      success: true,
      data: meta,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

/**
 * POST /api/tasks/recommend
 * Recommend protocols from already uploaded/local file paths.
 */
router.post('/recommend', async (req: Request, res: Response): Promise<void> => {
  try {
    const { leftFile, rightFile, operation = 'intersect' } = req.body
    if (!leftFile || !rightFile) {
      res.status(400).json({ success: false, error: 'leftFile and rightFile are required' })
      return
    }
    const root = taskService.getProjectRoot()
    const leftPath = path.resolve(root, leftFile)
    const rightPath = path.resolve(root, rightFile)
    if (!fs.existsSync(leftPath) || !fs.existsSync(rightPath)) {
      res.status(404).json({ success: false, error: 'input file not found' })
      return
    }
    const countRows = (filePath: string): number => {
      const rows = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/).filter((line) => line.trim()).length
      return Math.max(0, rows - (filePath.endsWith('.csv') || filePath.endsWith('.tsv') ? 1 : 0))
    }
    const leftCount = countRows(leftPath)
    const rightCount = countRows(rightPath)
    const recommendations = getProtocolRecommendations(leftCount, rightCount, operation)
    res.json({
      success: true,
      data: {
        leftCount,
        rightCount,
        operation,
        recommended: recommendations[0],
        recommendations,
      },
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

/**
 * GET /api/tasks
 * List all tasks, optionally filtered by status.
 */
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const status = req.query.status as string | undefined
    const tasks = taskService.listTasks(status)
    res.json({ success: true, data: tasks })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

/**
 * GET /api/tasks/:id
 * Get task details.
 */
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const meta = taskService.readTaskMeta(req.params.id)
    if (!meta) {
      res.status(404).json({ success: false, error: 'Task not found' })
      return
    }
    res.json({ success: true, data: meta })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

/**
 * GET /api/tasks/:id/log
 * Get task output log. Supports ?tail=N for last N lines.
 */
router.get('/:id/log', async (req: Request, res: Response): Promise<void> => {
  try {
    const tail = req.query.tail ? parseInt(req.query.tail as string, 10) : undefined
    const log = taskService.readTaskLog(req.params.id, tail)

    if (log === null) {
      res.status(404).json({ success: false, error: 'Log not found' })
      return
    }

    res.json({ success: true, data: log })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

/**
 * GET /api/tasks/:id/files/:filename
 * Download a task output file.
 */
router.get('/:id/files/:filename', async (req: Request, res: Response): Promise<void> => {
  try {
    const taskDir = path.join(taskService.getProjectRoot(), 'runs', 'tasks', req.params.id)
    const filename = req.params.filename

    // Security: prevent path traversal
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      res.status(400).json({ success: false, error: 'Invalid filename' })
      return
    }

    const filePath = path.join(taskDir, filename)
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ success: false, error: 'File not found' })
      return
    }

    res.download(filePath, filename)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

/**
 * GET /api/tasks/:id/files/:filename/preview
 * Preview file content (returns raw text or formatted JSON).
 */
router.get('/:id/files/:filename/preview', async (req: Request, res: Response): Promise<void> => {
  try {
    const filename = req.params.filename

    // Security: prevent path traversal
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      res.status(400).json({ success: false, error: 'Invalid filename' })
      return
    }

    const content = taskService.readPreviewFile(req.params.id, filename)
    if (content === null) {
      res.status(404).json({ success: false, error: 'File not found or too large to preview' })
      return
    }

    // Determine if it's JSON
    const isJson = filename.endsWith('.json')
    res.json({
      success: true,
      data: {
        filename,
        contentType: isJson ? 'json' : 'text',
        content: isJson ? (() => { try { return JSON.parse(content) } catch { return content } })() : content,
        raw: content,
        size: Buffer.byteLength(content, 'utf-8'),
      },
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

/**
 * DELETE /api/tasks/:id
 * Delete a single task and its data.
 */
router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const deleted = taskService.deleteTask(req.params.id)
    if (!deleted) {
      res.status(404).json({ success: false, error: 'Task not found' })
      return
    }
    res.json({ success: true, data: { taskId: req.params.id } })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

/**
 * DELETE /api/tasks
 * Delete all tasks.
 */
router.delete('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const count = taskService.deleteAllTasks()
    res.json({ success: true, data: { deleted: count } })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

export default router
