/**
 * Python CLI executor for running adaptive-psi commands.
 * Uses child_process.spawn to invoke Python CLI commands.
 * Pipeline: normalize_left → normalize_right → plan → run → report
 */
import { spawn } from 'child_process'
import fs from 'fs'
import path from 'path'
import net from 'net'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import * as taskService from './taskService.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const PROJECT_ROOT = path.resolve(__dirname, '..', '..')

const VENV_PYTHON = path.join(PROJECT_ROOT, '.venv', 'bin', 'python')
const PYTHON_CMD = process.env.PYTHON || (fs.existsSync(VENV_PYTHON) ? VENV_PYTHON : 'python')
const VENV_ADAPTIVE_PSI = path.join(PROJECT_ROOT, '.venv', 'bin', 'adaptive-psi')
const ADAPTIVE_PSI_CMD = process.env.ADAPTIVE_PSI || (fs.existsSync(VENV_ADAPTIVE_PSI) ? VENV_ADAPTIVE_PSI : 'adaptive-psi')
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

type OperationName = 'intersect' | 'union' | 'union-count' | 'match'

function normalizeOperationName(name?: string): OperationName {
  const mapping: Record<string, OperationName> = {
    intersect: 'intersect',
    intersection: 'intersect',
    union: 'union',
    'union-count': 'union-count',
    match: 'match',
    matching: 'match',
  }
  return mapping[name || 'intersect'] || 'intersect'
}

interface ProtocolRecommendation {
  engine: string
  mode: string
  score: number
  reason: string
  caveats: string[]
}

function recommendProtocols(leftCount: number, rightCount: number, operation: OperationName): ProtocolRecommendation[] {
  const smaller = Math.max(1, Math.min(leftCount, rightCount))
  const larger = Math.max(leftCount, rightCount)
  const ratio = larger / smaller
  const caveats = operation === 'intersect'
    ? []
    : [`${operation} 使用 PSI-assisted 后处理实现，底层隐私协议仍先执行求交`]

  let recommendations: ProtocolRecommendation[]
  if (ratio <= 8) {
    recommendations = [
      { engine: 'volepsi', mode: 'balanced', score: 96, reason: `双方规模接近 ratio=${ratio.toFixed(2)}，VOLE-PSI 是批量求交的稳健默认项`, caveats },
      { engine: 'kkrt', mode: 'balanced', score: 90, reason: 'SecretFlow 可用时，KKRT 是平衡场景的高性能候选', caveats: [] },
      { engine: 'apsi', mode: 'unbalanced', score: 45, reason: 'APSI 更适合大库加小查询，不建议作为平衡场景默认项', caveats: [] },
    ]
  } else if (ratio >= 16 && smaller <= 200_000) {
    recommendations = [
      { engine: 'apsi', mode: 'unbalanced', score: 94, reason: `高非对称 ratio=${ratio.toFixed(2)} 且小集合 ${smaller} 条，APSI 适合大库服务端和小批量私有查询`, caveats: ['较大集合应作为 sender/server，较小集合应作为 receiver/client', 'SenderDB 可复用时 APSI 优势更明显', ...caveats] },
      { engine: 'volepsi', mode: 'balanced', score: 82, reason: 'VOLE-PSI 是一次性任务的可靠回退，参数更简单且 CPU/内存开销低', caveats },
      { engine: 'rr22', mode: 'balanced', score: 72, reason: 'SecretFlow 可用时，RR22 可作为两方运行备选', caveats: [] },
    ]
  } else {
    recommendations = [
      { engine: 'volepsi', mode: 'balanced', score: 92, reason: `中等非对称 ratio=${ratio.toFixed(2)}，VOLE-PSI 可避免 APSI 参数和建库开销`, caveats },
      { engine: 'kkrt', mode: 'balanced', score: 84, reason: 'SecretFlow 可用时，KKRT 是可选平衡 PSI backend', caveats: [] },
      { engine: 'apsi', mode: 'unbalanced', score: 62, reason: '仅在小集合会对可复用大库反复查询时考虑 APSI', caveats: [] },
    ]
  }
  return recommendations.sort((a, b) => b.score - a.score)
}

export function getProtocolRecommendations(leftCount: number, rightCount: number, operation: string = 'intersect'): ProtocolRecommendation[] {
  return recommendProtocols(leftCount, rightCount, normalizeOperationName(operation))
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

function canonicalScalar(value: unknown): string {
  if (value == null) return ''
  return String(value).trim().replace(/\s+/g, ' ').toLowerCase()
}

function hashPsiItem(value: string, domainTag = 'adaptive-psi:v1'): string {
  return crypto.createHash('sha256').update(domainTag).update('\x1f').update(value).digest('hex')
}

function readSet(filePath: string): Set<string> {
  if (!fs.existsSync(filePath)) return new Set()
  return new Set(
    fs.readFileSync(filePath, 'utf-8')
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/^"|"$/g, ''))
      .filter(Boolean),
  )
}

function writeSet(filePath: string, items: Iterable<string>): void {
  const sorted = Array.from(new Set(items)).sort()
  fs.writeFileSync(filePath, sorted.map((item) => `${item}\n`).join(''), 'utf-8')
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        field += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(field)
      field = ''
    } else {
      field += ch
    }
  }
  fields.push(field)
  return fields
}

function csvEscape(value: string): string {
  if (!/[",\n\r]/.test(value)) return value
  return `"${value.replace(/"/g, '""')}"`
}

function filterStructuredRowsByKeys(sourcePath: string, outPath: string, keyColumns: string[], keys: Set<string>): number | null {
  const ext = path.extname(sourcePath).toLowerCase()
  if (!['.csv', '.tsv'].includes(ext)) return null
  if (!fs.existsSync(sourcePath)) return null
  const delimiter = ext === '.tsv' ? '\t' : ','
  const lines = fs.readFileSync(sourcePath, 'utf-8').split(/\r?\n/).filter((line) => line.length > 0)
  if (lines.length === 0) return 0
  const header = parseCsvLine(lines[0], delimiter)
  const indexes = keyColumns.map((col) => header.indexOf(col))
  if (indexes.some((idx) => idx < 0)) return null
  const output: string[] = [lines[0]]
  for (const line of lines.slice(1)) {
    const row = parseCsvLine(line, delimiter)
    const key = indexes.map((idx) => canonicalScalar(row[idx])).join('\x1e')
    const hashed = hashPsiItem(key)
    if (keys.has(hashed)) {
      output.push(row.map(csvEscape).join(delimiter))
    }
  }
  fs.writeFileSync(outPath, output.join('\n') + (output.length ? '\n' : ''), 'utf-8')
  return Math.max(0, output.length - 1)
}

function selectApsiParamsPath(queryCount: number): string | null {
  if (queryCount <= 512) return path.join(PROJECT_ROOT, 'configs', 'apsi_params', 'tiny_512.json')
  if (queryCount <= 2048) return null
  if (queryCount <= 4096) return path.join(PROJECT_ROOT, 'configs', 'apsi_params', 'query_4096.json')
  if (queryCount <= 5535) return path.join(PROJECT_ROOT, 'third_party', 'APSI', 'parameters', '1M-5535.json')
  if (queryCount <= 11041) return path.join(PROJECT_ROOT, 'third_party', 'APSI', 'parameters', '1M-11041.json')
  throw new Error(
    `APSI query side has ${queryCount} items, but bundled APSI params support up to 11041. ` +
    'Use VOLE-PSI/KKRT for larger one-shot queries or add a larger official APSI params_file.',
  )
}

function writeApsiRuntimeConfig(cwd: string, queryCount: number): string | null {
  const paramsPath = selectApsiParamsPath(queryCount)
  if (!paramsPath) return null
  if (!fs.existsSync(paramsPath)) {
    throw new Error(`APSI params file not found: ${paramsPath}`)
  }
  const configPath = path.join(cwd, 'apsi_runtime_config.yaml')
  fs.writeFileSync(configPath, `apsi:\n  params_file: ${JSON.stringify(paramsPath)}\n`, 'utf-8')
  return configPath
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
    const operation = normalizeOperationName(meta.operation)

    stageStartTimes['plan'] = Date.now()
    await taskService.updateTask(taskId, { status: 'planning' })
    await taskService.updateStage(taskId, 'plan', { status: 'running' })

    const requestedEngine = normalizeEngineName(meta.engine || 'auto')
    let selectedEngine = requestedEngine
    let recommendationReason = 'engine explicitly selected'

    // 'match' operation requires APSI engine
    if (operation === 'match') {
      selectedEngine = 'apsi'
    }

    if (selectedEngine === 'auto' && rightCount !== null) {
      const recommendations = recommendProtocols(leftCount, rightCount, operation)
      selectedEngine = recommendations[0]?.engine || 'volepsi'
      recommendationReason = recommendations[0]?.reason || 'fallback to VOLE-PSI'
      fs.appendFileSync(
        logPath,
        `\n[RECOMMEND] left=${leftCount} right=${rightCount} operation=${operation}\n` +
        recommendations.map((rec, idx) => (
          `  ${idx + 1}. ${rec.engine} score=${rec.score} mode=${rec.mode} reason=${rec.reason}`
        )).join('\n') +
        '\n',
      )
    } else if (rightCount !== null) {
      recommendationReason = `user selected ${selectedEngine}; left=${leftCount}, right=${rightCount}`
    }

    await taskService.updateTask(taskId, {
      engine: selectedEngine,
      requestedEngine,
      actualEngine: selectedEngine,
      recommendedEngine: selectedEngine,
      recommendationReason,
      leftSize: leftCount,
      rightSize: rightCount ?? undefined,
      protocol: {
        backend: selectedEngine === 'local' ? 'local' : 'docker-wrapper',
        role: meta.role || 'receiver',
        peerRole: meta.role === 'sender' ? 'receiver' : 'sender',
      },
    })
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
    const pairDir = path.join(cwd, 'pair')

    await taskService.updateTask(taskId, {
      protocol: { role: meta.role || 'receiver', host: meta.host || '127.0.0.1', port: meta.port || 1212 },
    })

    if (!rightNormalized && !meta.peerCount) {
      throw new Error('rightFile or peerCount is required to run PSI')
    }

    if (rightNormalized && selectedEngine === 'local') {
      const runArgs = [
        'run',
        leftNormalized,
        '--out', outputPath,
        '--role', meta.role || 'receiver',
        '--host', meta.host || '127.0.0.1',
        '--port', String(meta.port || 1212),
        '--engine', selectedEngine,
        '--op', 'intersect',
        '--json-report', reportPath,
        '--peer-input', rightNormalized,
        '--allow-insecure-local',
      ]
      const runResult = await runCommand(runArgs, PROJECT_ROOT, logPath)
      if (runResult.exitCode !== 0) {
        throw new Error(`PSI run failed (exit ${runResult.exitCode}): ${runResult.stderr.slice(-1000)}`)
      }
    } else if (rightNormalized && meta.autoPeer !== false) {
      const runPort = await findFreePort()
      await taskService.updateTask(taskId, {
        protocol: { role: 'sender/receiver pair', host: '127.0.0.1', port: runPort },
      })
      const pairLeft = selectedEngine === 'apsi' && leftCount < (rightCount || 0) ? rightNormalized : leftNormalized
      const pairRight = selectedEngine === 'apsi' && leftCount < (rightCount || 0) ? leftNormalized : rightNormalized
      const apsiQueryCount = selectedEngine === 'apsi'
        ? (pairRight === leftNormalized ? leftCount : (rightCount || 0))
        : 0
      const apsiConfig = selectedEngine === 'apsi' ? writeApsiRuntimeConfig(cwd, apsiQueryCount) : null
      if (selectedEngine === 'apsi' && pairLeft !== leftNormalized) {
        fs.appendFileSync(logPath, '\n[APSI] Swapping pair roles so the larger set runs as sender/server.\n')
      }
      const buildPairArgs = (pairEngine: string, timeoutSeconds: number, pairPort = runPort) => {
        const args = [
          path.join(PROJECT_ROOT, 'scripts', 'run_pair_protocol.py'),
          '--engine', pairEngine,
          '--left', pairLeft,
          '--right', pairRight,
          '--port', String(pairPort),
          '--threads', '4',
          '--out-dir', pairDir,
          '--adaptive-psi', ADAPTIVE_PSI_CMD,
          '--timeout', String(timeoutSeconds),
        ]
        args.push('--mode', pairEngine === 'apsi' ? 'unbalanced' : 'balanced')
        return args
      }
      let pairArgs = buildPairArgs(selectedEngine, selectedEngine === 'apsi' ? 15 : 900)
      if (apsiConfig) {
        pairArgs.push('--config', apsiConfig)
        fs.appendFileSync(logPath, `\n[APSI] query_count=${apsiQueryCount}; using runtime config ${apsiConfig}\n`)
      }
      fs.appendFileSync(logPath, `\n[AUTO-PAIR] ${PYTHON_CMD} ${pairArgs.join(' ')}\n`)
      const runPair = (args: string[]) => new Promise<{ stdout: string; stderr: string; exitCode: number }>((resolve, reject) => {
        const child = spawn(PYTHON_CMD, args, {
          cwd: PROJECT_ROOT,
          env: getPythonEnv(),
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (data: Buffer) => {
          const text = data.toString()
          stdout += text
          fs.appendFileSync(logPath, text)
        })
        child.stderr.on('data', (data: Buffer) => {
          const text = data.toString()
          stderr += text
          fs.appendFileSync(logPath, text)
        })
        child.on('close', (code) => resolve({ stdout, stderr, exitCode: code ?? -1 }))
        child.on('error', reject)
      })
      let pairResult = await runPair(pairArgs)
      const pairError = pairResult.stderr.slice(-1000) || pairResult.stdout.slice(-1000)
      if (pairResult.exitCode !== 0 && selectedEngine === 'apsi') {
        fs.appendFileSync(logPath, `\n[FALLBACK] APSI pair failed (${pairError.slice(-300)}); retrying the same pair with VOLE-PSI.\n`)
        selectedEngine = 'volepsi'
        const fallbackPort = await findFreePort()
        await taskService.updateTask(taskId, {
          protocol: { port: fallbackPort, fallbackFrom: 'apsi', fallbackReason: pairError.slice(-1000) },
        })
        pairArgs = buildPairArgs(selectedEngine, 900, fallbackPort)
        pairResult = await runPair(pairArgs)
        if (pairResult.exitCode === 0) {
          await taskService.updateTask(taskId, {
            engine: selectedEngine,
            actualEngine: selectedEngine,
            recommendationReason: `${recommendationReason}; APSI failed (${pairError.slice(-240)}), transparently fell back to VOLE-PSI`,
            protocol: { fallbackFrom: 'apsi', fallbackReason: pairError.slice(-1000) },
          })
        }
      }
      if (pairResult.exitCode !== 0) {
        const finalError = pairResult.stderr.slice(-1000) || pairResult.stdout.slice(-1000)
        throw new Error(`Pair PSI run failed (exit ${pairResult.exitCode}): ${finalError}`)
      }
      const receiverOutput = selectedEngine === 'apsi'
        ? path.join(pairDir, 'party_b_apsi_intersection.out')
        : path.join(pairDir, `party_b_${selectedEngine}.csv`)
      if (!fs.existsSync(receiverOutput)) {
        throw new Error(`Pair PSI run completed but receiver output is missing: ${receiverOutput}`)
      }
      fs.copyFileSync(receiverOutput, outputPath)
      const receiverReport = path.join(pairDir, `party_b_${selectedEngine}_report.json`)
      if (fs.existsSync(receiverReport)) {
        fs.copyFileSync(receiverReport, reportPath)
      }
    } else {
      const runArgs = [
        'run',
        leftNormalized,
        '--out', outputPath,
        '--role', meta.role || 'receiver',
        '--host', meta.host || '127.0.0.1',
        '--port', String(meta.port || 1212),
        '--engine', selectedEngine,
        '--op', 'intersect',
        '--json-report', reportPath,
      ]
      if (rightCount !== null) runArgs.push('--peer-count', String(rightCount))
      if (selectedEngine === 'apsi') {
        const apsiConfig = writeApsiRuntimeConfig(cwd, leftCount)
        if (apsiConfig) runArgs.push('--config', apsiConfig)
      }
      const runResult = await runCommand(runArgs, PROJECT_ROOT, logPath)
      if (runResult.exitCode !== 0) {
        throw new Error(`PSI run failed (exit ${runResult.exitCode}): ${runResult.stderr.slice(-1000)}`)
      }
    }

    const intersection = readSet(outputPath)
    let unionSize: number | undefined
    let matchSize: number | undefined
    if (rightNormalized && operation === 'union') {
      const unionPath = path.join(cwd, 'union.txt')
      const union = new Set([...readSet(leftNormalized), ...readSet(rightNormalized)])
      writeSet(unionPath, union)
      unionSize = union.size
      fs.appendFileSync(logPath, `\n[UNION] PSI-assisted union written to ${unionPath}\n`)
    } else if (operation === 'union-count') {
      unionSize = leftCount + (rightCount || 0) - intersection.size
      const unionCountPath = path.join(cwd, 'union-count.txt')
      fs.writeFileSync(
        unionCountPath,
        `left_size=${leftCount}\nright_size=${rightCount || 0}\nintersection_size=${intersection.size}\nunion_size=${unionSize}\nformula=|A union B| = |A| + |B| - |A intersection B|\n`,
        'utf-8',
      )
      fs.appendFileSync(logPath, `\n[UNION-COUNT] union size=${unionSize}, summary written to ${unionCountPath}\n`)
    } else if (rightNormalized && operation === 'match') {
      const matchKeysPath = path.join(cwd, 'matched_keys.txt')
      fs.copyFileSync(outputPath, matchKeysPath)
      const leftMatchPath = path.join(cwd, 'matched_left.csv')
      const rightMatchPath = path.join(cwd, 'matched_right.csv')
      const leftRows = filterStructuredRowsByKeys(leftFileAbs, leftMatchPath, meta.keyColumns, intersection)
      const rightRows = filterStructuredRowsByKeys(path.resolve(PROJECT_ROOT, meta.rightFile || ''), rightMatchPath, meta.keyColumns, intersection)
      matchSize = intersection.size
      fs.appendFileSync(
        logPath,
        `\n[MATCH] matched keys=${intersection.size}, left rows=${leftRows ?? 'n/a'}, right rows=${rightRows ?? 'n/a'}\n`,
      )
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
    for (const extraName of ['union.txt', 'union-count.txt', 'matched_keys.txt', 'matched_left.csv', 'matched_right.csv']) {
      const extraPath = path.join(cwd, extraName)
      if (fs.existsSync(extraPath)) {
        const stat = fs.statSync(extraPath)
        outputFiles.push({ name: extraName, path: extraPath, size: stat.size })
      }
    }
    for (const pairName of [`${selectedEngine}_pair_summary.json`, `${selectedEngine}_pair_summary.md`]) {
      const pairPath = path.join(pairDir, pairName)
      if (fs.existsSync(pairPath)) {
        const stat = fs.statSync(pairPath)
        outputFiles.push({ name: pairName, path: pairPath, size: stat.size })
      }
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

    await taskService.updateTask(taskId, {
      outputFiles,
      intersectionSize: intersection.size,
      unionSize,
      matchSize,
    })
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
