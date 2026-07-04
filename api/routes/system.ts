/**
 * System status routes.
 * GET /api/status - Return system health information.
 */
import { Router, type Request, type Response } from 'express'
import { execSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const PROJECT_ROOT = path.resolve(__dirname, '..', '..')

const router = Router()

/**
 * Check if a command is available on PATH.
 */
function checkCommand(cmd: string): boolean {
  try {
    execSync(`which ${cmd}`, { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/**
 * Check if adaptive_psi Python module is importable.
 */
function checkPythonModule(): boolean {
  try {
    execSync(
      `PYTHONPATH="${path.join(PROJECT_ROOT, 'src')}" python3 -c "from adaptive_psi.cli import app"`,
      { stdio: 'ignore' },
    )
    return true
  } catch {
    return false
  }
}

/**
 * Get disk space info for the project directory.
 */
function getDiskSpace(): { total: number; free: number } | null {
  try {
    // Use df to get disk info for the project root
    const output = execSync(`df -k "${PROJECT_ROOT}" | tail -1`, { encoding: 'utf-8' })
    const parts = output.trim().split(/\s+/)
    if (parts.length >= 4) {
      // parts[1] = total 1K blocks, parts[3] = available 1K blocks
      return {
        total: parseInt(parts[1], 10) * 1024,
        free: parseInt(parts[3], 10) * 1024,
      }
    }
  } catch {
    // Not available
  }
  return null
}

/**
 * Check if config file exists.
 */
function checkConfigExists(configName: string): boolean {
  return fs.existsSync(path.join(PROJECT_ROOT, 'configs', configName))
}

/**
 * GET /api/status
 * Return system status.
 */
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const pythonAvailable = checkCommand('python3')
    const adaptivePsiAvailable = pythonAvailable && checkPythonModule()

    const status = {
      python: {
        available: pythonAvailable,
        path: pythonAvailable ? execSync('which python3', { encoding: 'utf-8' }).trim() : null,
        version: pythonAvailable
          ? execSync('python3 --version', { encoding: 'utf-8' }).trim()
          : null,
      },
      adaptive_psi: {
        available: adaptivePsiAvailable,
      },
      configs: {
        default: checkConfigExists('default.yaml'),
        runtime: checkConfigExists('runtime.yaml'),
      },
      disk: getDiskSpace(),
      node: {
        version: process.version,
        uptime: process.uptime(),
      },
    }

    res.json({ success: true, data: status })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ success: false, error: msg })
  }
})

export default router
