/**
 * Python CLI executor for running adaptive-psi commands.
 * Uses child_process.spawn to invoke Python CLI commands.
 * Pipeline: normalize_left → normalize_right → plan → run → report
 */
import { spawn, type ChildProcess } from 'child_process'
import fs from 'fs'
import path from 'path'
import net from 'net'
import { fileURLToPath } from 'url'
import * as taskService from './taskService.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const PROJECT_ROOT = path.resolve(__dirname, '..', '..')

const PYTHON_CMD = 'python3.11'
const CLI_MODULE = 'adaptive_psi.cli'

const TIMEOUT_MS = 30 * 60 * 1000 // 30 minutes per command

/**
 * Map frontend engine names to Python CLI engine names.
 *
 * Frontend display names: auto, balanced-volepsi, unbalanced-apsi,
 * balanced, unbalanced, local, ecdh, kkrt, rr22
 */
function normalizeEngineName(name: string): string {
  const mapping: Record<string, string> = {
    'balanced-volepsi': 'volepsi',
    'unbalanced-apsi': 'apsi',
    'balanced': 'volepsi',
    'unbalanced': 'apsi',
    'balanced-ecdh': 'ecdh',
    'balanced-kkrt': 'kkrt',
    'balanced-rr22': 'rr22',
  }
  return mapping[name] || name
}

function getPythonEnv(): NodeJS.ProcessEnv {
  // All engines use Docker wrapper scripts on macOS (ARM64 can't run Linux ELF directly)
  const volepsiFrontend = path.join(PROJECT_ROOT, 'scripts', 'volepsi-frontend')
  const apsiSender = path.join(PROJECT_ROOT, 'scripts', 'apsi-sender')
  const apsiReceiver = path.join(PROJECT_ROOT, 'scripts', 'apsi-receiver')
  // SecretFlow uses the engine's built-in Docker fallback (backend: auto)
  // No SECRETFLOW_PSI_BIN needed — the engine detects no local binary and uses Docker.
  return {
    ...process.env,
    PYTHONPATH: path.join(PROJECT_ROOT, 'src'),
    PYTHONUNBUFFERED: '1',
    VOLEPSI_FRONTEND: volepsiFrontend,
    APSI_SENDER: apsiSender,
    APSI_RECEIVER: apsiReceiver,
  }
}

/**
 * A simple helper to run a command, stream stdout/stderr to a log file,
 * and return the collected output.
 */
function runCommand(
  args: string[],
  cwd: string,
  logPath: string,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    const logStream = fs.createWriteStream(logPath, { flags: 'a' })

    const header = `\n[${new Date().toISOString()}] $ ${PYTHON_CMD} -m ${CLI_MODULE} ${args.join(' ')}\n\n`
    logStream.write(header)

    const child = spawn(PYTHON_CMD, ['-m', CLI_MODULE, ...args], {
      cwd,
      env: getPythonEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''

    child.stdout.on('data', (data: Buffer) => {
      const text = data.toString()
      stdout += text
      logStream.write(text)
    })

    child.stderr.on('data', (data: Buffer) => {
      const text = data.toString()
      stderr += text
      logStream.write(text)
    })

    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      logStream.write(`\n[TIMEOUT after ${TIMEOUT_MS}ms]\n`)
    }, TIMEOUT_MS)

    child.on('close', (code) => {
      clearTimeout(timer)
      logStream.write(`\n[exit code: ${code}]\n`)
      logStream.end()
      resolve({ stdout, stderr, exitCode: code ?? -1 })
    })

    child.on('error', (err) => {
      clearTimeout(timer)
      logStream.write(`\n[spawn error: ${err.message}]\n`)
      logStream.end()
      reject(err)
    })
  })
}

/**
 * Detect if file is a structured format needing normalization.
 */
function needsNormalize(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  return ['.csv', '.tsv', '.jsonl', '.ndjson'].includes(ext)
}

/**
 * Count lines in a file.
 */
function countLines(filePath: string): number {
  if (!fs.existsSync(filePath)) return 0
  const content = fs.readFileSync(filePath, 'utf-8')
  return content.split('\n').filter((l) => l.trim()).length
}

/**
 * Find an available TCP port on localhost.
 */
function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      if (addr && typeof addr === 'object') {
        const port = addr.port
        server.close(() => resolve(port))
      } else {
        server.close(() => reject(new Error('Failed to get port')))
      }
    })
    server.on('error', reject)
  })
}

/**
 * Launch the peer (opposite role) process for two-party PSI.
 * Returns the ChildProcess handle so caller can kill it later.
 */
function spawnPeerProcess(
  args: string[],
  logPath: string,
): ChildProcess {
  const logStream = fs.createWriteStream(logPath, { flags: 'a' })
  const peerPrefix = `[PEER] `

  const header = `\n[${new Date().toISOString()}] ${peerPrefix}${PYTHON_CMD} -m ${CLI_MODULE} ${args.join(' ')}\n\n`
  logStream.write(header)

  const child = spawn(PYTHON_CMD, ['-m', CLI_MODULE, ...args], {
    cwd: taskService.getProjectRoot(),
    env: getPythonEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  let stderr = ''

  child.stdout.on('data', (data: Buffer) => {
    logStream.write(peerPrefix + data.toString())
  })

  child.stderr.on('data', (data: Buffer) => {
    const text = data.toString()
    stderr += text
    logStream.write(peerPrefix + text)
  })

  child.on('close', (code) => {
    logStream.write(`\n${peerPrefix}[exit code: ${code}]\n`)
    logStream.end()
  })

  child.on('error', (err) => {
    logStream.write(`\n${peerPrefix}[spawn error: ${err.message}]\n`)
    logStream.end()
  })

  // Attach error tracer for later diagnosis
  ;(child as ChildProcess & { _peerStderr: string })._peerStderr = stderr

  return child
}

/**
 * Run the full PSI pipeline for a task.
 * This is called asynchronously after task creation.
 */
export async function executeTask(taskId: string): Promise<void> {
  const meta = taskService.readTaskMeta(taskId)
  if (!meta) {
    console.error(`Task ${taskId} not found`)
    return
  }

  const cwd = path.join(PROJECT_ROOT, 'runs', 'tasks', taskId)
  const logPath = path.join(cwd, 'output.log')

  // Initialize log file
  fs.writeFileSync(logPath, `=== Adaptive PSI Task: ${taskId} ===\nStarted at: ${meta.createdAt}\n\n`, 'utf-8')

  const startedAt = Date.now()
  const stageStartTimes: Record<string, number> = {}
  let peerProcess: ChildProcess | null = null

  try {
    // Step 1: Normalize left file
    stageStartTimes['normalize_left'] = Date.now()
    await taskService.updateTask(taskId, { status: 'normalizing' })
    await taskService.updateStage(taskId, 'normalize_left', { status: 'running' })

    const ext = path.extname(meta.leftFile).toLowerCase()
    const leftBasename = path.basename(meta.leftFile, ext)
    const leftNormalized = path.join(cwd, `${leftBasename}_normalized.txt`)

    const leftFileAbs = path.resolve(PROJECT_ROOT, meta.leftFile)

    if (needsNormalize(meta.leftFile)) {
      const normArgs = [
        'normalize',
        leftFileAbs,
        '--out', leftNormalized,
        ...meta.keyColumns.flatMap((col) => ['--key-col', col]),
      ]
      if (meta.labelColumn) {
        normArgs.push('--label-col', meta.labelColumn)
      }

      const result = await runCommand(normArgs, cwd, logPath)
      if (result.exitCode !== 0) {
        throw new Error(`Normalize left failed (exit ${result.exitCode}): ${result.stderr.slice(-1000)}`)
      }
    } else {
      // Already normalized: copy to task dir
      fs.copyFileSync(leftFileAbs, leftNormalized)
      const logMsg = `Left file is already in normalized format, copied to ${leftNormalized}\n`
      fs.appendFileSync(logPath, logMsg)
    }

    await taskService.updateStage(taskId, 'normalize_left', { 
      status: 'done', 
      duration: Date.now() - (stageStartTimes['normalize_left'] || Date.now()),
    })

    // Step 2: Normalize right file (optional)
    let rightNormalized: string | null = null
    if (meta.rightFile) {
      stageStartTimes['normalize_right'] = Date.now()
      await taskService.updateStage(taskId, 'normalize_right', { status: 'running' })

      const rext = path.extname(meta.rightFile).toLowerCase()
      const rightBasename = path.basename(meta.rightFile, rext)
      rightNormalized = path.join(cwd, `${rightBasename}_normalized.txt`)
      const rightFileAbs = path.resolve(PROJECT_ROOT, meta.rightFile)

      if (needsNormalize(meta.rightFile)) {
        const normArgs = [
          'normalize',
          rightFileAbs,
          '--out', rightNormalized,
          ...meta.keyColumns.flatMap((col) => ['--key-col', col]),
        ]

        const result = await runCommand(normArgs, cwd, logPath)
        if (result.exitCode !== 0) {
          throw new Error(`Normalize right failed (exit ${result.exitCode}): ${result.stderr.slice(-1000)}`)
        }
      } else {
        fs.copyFileSync(rightFileAbs, rightNormalized)
        const logMsg = `Right file is already in normalized format, copied to ${rightNormalized}\n`
        fs.appendFileSync(logPath, logMsg)
      }

      await taskService.updateStage(taskId, 'normalize_right', { 
        status: 'done',
        duration: Date.now() - (stageStartTimes['normalize_right'] || Date.now()),
      })
    } else {
      stageStartTimes['normalize_right'] = Date.now()
      await taskService.updateStage(taskId, 'normalize_right', { 
        status: 'done',
        duration: 0,
      })
    }

    // Step 3: Plan - determine protocol engine
    const leftCount = countLines(leftNormalized)
    const rightCount = rightNormalized ? countLines(rightNormalized) : (meta.peerCount || null)

    stageStartTimes['plan'] = Date.now()
    await taskService.updateTask(taskId, { status: 'planning' })
    await taskService.updateStage(taskId, 'plan', { status: 'running' })

    let selectedEngine = normalizeEngineName(meta.engine || 'auto')

    // 'match' operation requires APSI engine
    if (meta.operation === 'match') {
      selectedEngine = 'apsi'
    }

    if (meta.peerCount) {
      // If peerCount is provided and engine is auto, run plan to determine
      if (selectedEngine === 'auto') {
        const planArgs = ['plan', String(leftCount), String(rightCount)]
        if (meta.engine && meta.engine !== 'auto') {
          planArgs.push('--engine', normalizeEngineName(meta.engine))
        }
        const planResult = await runCommand(planArgs, cwd, logPath)
        if (planResult.exitCode === 0) {
          // Parse engine from plan output: look for "engine" field
          const engineMatch = planResult.stdout.match(/engine\s*\│\s*(\S+)/)
          if (engineMatch) {
            selectedEngine = engineMatch[1].trim()
          }
        }
        // If plan fails, still continue with default engine
      }
    }

    await taskService.updateTask(taskId, { engine: selectedEngine })
    await taskService.updateStage(taskId, 'plan', { 
      status: 'done',
      duration: Date.now() - (stageStartTimes['plan'] || Date.now()),
    })

    // Step 4: Run PSI
    stageStartTimes['run'] = Date.now()
    await taskService.updateTask(taskId, { status: 'running' })
    await taskService.updateStage(taskId, 'run', { status: 'running' })

    const outputPath = path.join(cwd, 'intersection.txt')
    const reportPath = path.join(cwd, 'report.json')

    const isTwoParty = selectedEngine !== 'local' && selectedEngine !== 'auto'
    const shouldAutoPeer = meta.autoPeer && isTwoParty && rightNormalized

    let runPort: number = meta.port || 1212

    if (shouldAutoPeer) {
      // Allocate a free localhost port
      runPort = await findFreePort()
      const peerRole = (meta.role === 'sender') ? 'receiver' : 'sender'

      // Launch peer process with opposite role
      const peerOut = path.join(cwd, 'intersection.txt')
      const peerReport = path.join(cwd, 'report.json')
      const peerArgs = [
        'run',
        rightNormalized!,
        '--out', peerOut,
        '--role', peerRole,
        '--host', '127.0.0.1',
        '--port', String(runPort),
        '--engine', selectedEngine,
        '--json-report', peerReport,
        '--peer-input', leftNormalized,
      ]

      if (meta.operation && meta.operation !== 'intersect') {
        peerArgs.push('--op', meta.operation)
      }

      fs.appendFileSync(logPath, `\n[AUTO-PAIR] Launching peer as ${peerRole} on 127.0.0.1:${runPort}\n`)
      peerProcess = spawnPeerProcess(peerArgs, logPath)

      // Give peer a moment to bind and listen
      await new Promise((r) => setTimeout(r, 1500))
    }

    const runArgs = [
      'run',
      leftNormalized,
      '--out', outputPath,
      '--role', meta.role || 'receiver',
      '--host', meta.host || '127.0.0.1',
      '--port', String(runPort),
      '--engine', selectedEngine,
      '--json-report', reportPath,
    ]

    if (meta.operation && meta.operation !== 'intersect') {
      runArgs.push('--op', meta.operation)
    }

    if (meta.peerCount !== undefined) {
      runArgs.push('--peer-count', String(meta.peerCount))
    }

    if (rightNormalized && selectedEngine === 'local') {
      runArgs.push('--peer-input', rightNormalized)
      runArgs.push('--allow-insecure-local')
    }

    let runResult
    try {
      // Use PROJECT_ROOT as cwd so relative paths in config (e.g. APSI params_file) resolve correctly
      runResult = await runCommand(runArgs, PROJECT_ROOT, logPath)
    } finally {
      if (peerProcess && !peerProcess.killed) {
        try { peerProcess.kill('SIGTERM') } catch { /* ignore */ }
      }
    }

    // If peer exited non-zero, augment error message
    if (peerProcess && shouldAutoPeer) {
      const peerStderr = (peerProcess as ChildProcess & { _peerStderr?: string })._peerStderr || ''
      if (runResult.exitCode !== 0 && peerStderr) {
        throw new Error(
          `PSI run failed (exit ${runResult.exitCode}): ${runResult.stderr.slice(-500)}\n` +
          `[PEER stderr]: ${peerStderr.slice(-500)}`
        )
      }
    }

    if (runResult.exitCode !== 0) {
      throw new Error(`PSI run failed (exit ${runResult.exitCode}): ${runResult.stderr.slice(-1000)}`)
    }

    await taskService.updateStage(taskId, 'run', { 
      status: 'done',
      duration: Date.now() - (stageStartTimes['run'] || Date.now()),
    })

    // Step 5: Report
    stageStartTimes['report'] = Date.now()
    await taskService.updateStage(taskId, 'report', { status: 'running' })

    // Collect output files
    const outputFiles: { name: string; path: string; size: number }[] = []
    if (fs.existsSync(outputPath)) {
      const stat = fs.statSync(outputPath)
      outputFiles.push({ name: 'intersection.txt', path: outputPath, size: stat.size })
    }
    if (fs.existsSync(reportPath)) {
      const stat = fs.statSync(reportPath)
      outputFiles.push({ name: 'report.json', path: reportPath, size: stat.size })
    }
    // Also include normalized files
    if (fs.existsSync(leftNormalized)) {
      const stat = fs.statSync(leftNormalized)
      outputFiles.push({ name: `${leftBasename}_normalized.txt`, path: leftNormalized, size: stat.size })
    }
    if (rightNormalized && fs.existsSync(rightNormalized)) {
      const stat = fs.statSync(rightNormalized)
      const rext = path.extname(meta.rightFile || '').toLowerCase()
      const rightBasename = path.basename(meta.rightFile || 'right', rext)
      outputFiles.push({ name: `${rightBasename}_normalized.txt`, path: rightNormalized, size: stat.size })
    }

    await taskService.updateTask(taskId, { outputFiles })
    await taskService.updateStage(taskId, 'report', { 
      status: 'done',
      duration: Date.now() - (stageStartTimes['report'] || Date.now()),
    })

    // Build timing breakdown from per-stage durations (already computed at stage completion)
    const taskMeta = taskService.readTaskMeta(taskId)
    const timing: import('./taskService').TimingBreakdown = {}
    for (const stage of taskMeta?.stages || []) {
      if (stage.duration != null) {
        ;(timing as Record<string, number>)[stage.name] = stage.duration
      }
    }

    // Extract protocol time from report.json
    try {
      if (fs.existsSync(reportPath)) {
        const report = JSON.parse(fs.readFileSync(reportPath, 'utf-8'))
        if (report.result?.wall_time_sec != null) {
          timing.protocol = Math.round(report.result.wall_time_sec * 1000)
        }
        if (report.result?.bytes_sent != null) timing.bytes_sent = report.result.bytes_sent
        if (report.result?.bytes_received != null) timing.bytes_received = report.result.bytes_received
      }
    } catch { /* ignore parse errors */ }

    await taskService.updateTask(taskId, { timing })

    // Mark completed
    const duration = Date.now() - startedAt
    await taskService.updateTask(taskId, {
      status: 'completed',
      completedAt: new Date().toISOString(),
      duration,
    })

    fs.appendFileSync(logPath, `\n=== Task completed in ${duration}ms ===\n`)
  } catch (err: unknown) {
    // Ensure peer process is killed on failure
    if (peerProcess && !peerProcess.killed) {
      try { peerProcess.kill('SIGTERM') } catch { /* ignore */ }
    }
    const errorMsg = err instanceof Error ? err.message : String(err)
    const duration = Date.now() - startedAt

    // Mark current stage as failed
    const meta = taskService.readTaskMeta(taskId)
    if (meta) {
      for (const stage of meta.stages) {
        if (stage.status === 'running') {
          await taskService.updateStage(taskId, stage.name, { status: 'failed' })
        }
      }
    }

    await taskService.updateTask(taskId, {
      status: 'failed',
      completedAt: new Date().toISOString(),
      duration,
      error: errorMsg,
    })

    fs.appendFileSync(logPath, `\n=== Task FAILED after ${duration}ms: ${errorMsg} ===\n`)
    console.error(`Task ${taskId} failed: ${errorMsg}`)
  }
}
