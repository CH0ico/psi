/**
 * Configuration routes.
 * GET  /api/config - Read current config from configs/default.yaml (or runtime overlay)
 * PUT  /api/config - Update runtime config, writes to configs/runtime.yaml
 */
import { Router, type Request, type Response } from 'express'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const PROJECT_ROOT = path.resolve(__dirname, '..', '..')

const DEFAULT_CONFIG = path.join(PROJECT_ROOT, 'configs', 'default.yaml')
const RUNTIME_CONFIG = path.join(PROJECT_ROOT, 'configs', 'runtime.yaml')

const router = Router()

/**
 * GET /api/config
 * Read current configuration.
 */
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    // Prefer runtime config if available, otherwise fall back to default
    const configPath = fs.existsSync(RUNTIME_CONFIG) ? RUNTIME_CONFIG : DEFAULT_CONFIG

    if (!fs.existsSync(configPath)) {
      res.status(404).json({ success: false, error: 'No configuration file found' })
      return
    }

    const content = fs.readFileSync(configPath, 'utf-8')
    res.json({ success: true, data: { path: configPath, content } })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

/**
 * PUT /api/config
 * Update runtime configuration.
 */
router.put('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const { content } = req.body

    if (!content || typeof content !== 'string') {
      res.status(400).json({ success: false, error: 'content (YAML string) is required' })
      return
    }

    // Ensure parent directory exists
    const dir = path.dirname(RUNTIME_CONFIG)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }

    fs.writeFileSync(RUNTIME_CONFIG, content, 'utf-8')

    res.json({ success: true, data: { path: RUNTIME_CONFIG, message: 'Configuration updated' } })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

export default router
