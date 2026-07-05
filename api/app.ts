/**
 * This is a API server
 */

import express, {
  type Request,
  type Response,
  type NextFunction,
} from 'express'
import cors from 'cors'
import path from 'path'
import dotenv from 'dotenv'
import { fileURLToPath } from 'url'
import tasksRoutes from './routes/tasks.js'
import configRoutes from './routes/config.js'
import systemRoutes from './routes/system.js'
import filesRoutes from './routes/files.js'

// for esm mode
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// load env
dotenv.config()

const app: express.Application = express()

app.use(cors())
app.use(express.json({ limit: '10mb' }))
app.use(express.urlencoded({ extended: true, limit: '10mb' }))

/**
 * API Routes
 */
app.use('/api/tasks', tasksRoutes)
app.use('/api/config', configRoutes)
app.use('/api/status', systemRoutes)
app.use('/api/files', filesRoutes)

/**
 * Static file serving for task output files (runs/ directory)
 */
const runsDir = path.resolve(__dirname, '..', 'runs')
app.use('/runs', express.static(runsDir))

/**
 * In production, serve the built frontend from dist/
 */
if (process.env.NODE_ENV === 'production') {
  const distDir = path.resolve(__dirname, '..', 'dist')
  app.use(express.static(distDir))
  // SPA fallback: return index.html for non-API routes
  app.get(/^(?!\/api\/)/, (req: Request, res: Response) => {
    res.sendFile(path.join(distDir, 'index.html'))
  })
}

/**
 * health
 */
app.use(
  '/api/health',
  (_req: Request, res: Response): void => {
    res.status(200).json({
      success: true,
      message: 'ok',
    })
  },
)

/**
 * error handler middleware
 */
app.use((_error: Error, _req: Request, res: Response, _next: NextFunction) => {
  void _next
  res.status(500).json({
    success: false,
    error: 'Server internal error',
  })
})

/**
 * 404 handler
 */
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: 'API not found',
  })
})

export default app
