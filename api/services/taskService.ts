/**
 * PSI task lifecycle service.
 * Manages task creation, status updates, persistence, and queries.
 */
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const PROJECT_ROOT = path.resolve(__dirname, '..', '..')

export type TaskStatus =
  | 'pending'
  | 'normalizing'
  | 'planning'
  | 'running'
  | 'completed'
  | 'failed'

export interface StageInfo {
  name: string
  status: 'pending' | 'running' | 'done' | 'failed'
  duration?: number
  log?: string
}

export interface TimingBreakdown {
  normalize_left?: number
  normalize_right?: number
  plan?: number
  run?: number
  report?: number
  /** Protocol time from the engine report (subprocess wall_time_sec in ms) */
  protocol?: number
  /** Network bytes sent during protocol subprocess */
  bytes_sent?: number
  /** Network bytes received during protocol subprocess */
  bytes_received?: number
}

export interface TaskMeta {
  taskId: string
  status: TaskStatus
  createdAt: string
  completedAt?: string
  engine?: string
  requestedEngine?: string
  actualEngine?: string
  recommendedEngine?: string
  recommendationReason?: string
  leftFile: string
  rightFile?: string
  keyColumns: string[]
  labelColumn?: string
  operation?: 'intersect' | 'intersection' | 'union' | 'union-count' | 'match' | 'matching'
  peerCount?: number
  role?: string
  host?: string
  port?: number
  autoPeer?: boolean
  duration?: number
  timing?: TimingBreakdown
  leftSize?: number
  rightSize?: number
  intersectionSize?: number
  unionSize?: number
  matchSize?: number
  error?: string
  protocol?: {
    backend?: string
    role?: string
    peerRole?: string
    host?: string
    port?: number
    configFile?: string
    fallbackFrom?: string
    fallbackReason?: string
  }
  stages: StageInfo[]
  outputFiles: { name: string; path: string; size: number }[]
}

/**
 * Generate a unique task ID using timestamp + random hex.
 */
export function generateTaskId(): string {
  const ts = Date.now().toString(36)
  const rand = crypto.randomBytes(4).toString('hex')
  return `${ts}${rand}`
}

/**
 * Resolve the task directory on disk.
 */
function taskDir(taskId: string): string {
  return path.join(PROJECT_ROOT, 'runs', 'tasks', taskId)
}

/**
 * Ensure the task directory exists.
 */
function ensureTaskDir(taskId: string): string {
  const dir = taskDir(taskId)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * Read task meta from disk.
 */
export function readTaskMeta(taskId: string): TaskMeta | null {
  const metaPath = path.join(taskDir(taskId), 'meta.json')
  if (!fs.existsSync(metaPath)) return null
  try {
    const raw = fs.readFileSync(metaPath, 'utf-8')
    return JSON.parse(raw) as TaskMeta
  } catch {
    return null
  }
}

/**
 * Write task meta to disk.
 */
export function writeTaskMeta(meta: TaskMeta): void {
  const dir = ensureTaskDir(meta.taskId)
  const metaPath = path.join(dir, 'meta.json')
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf-8')
}

/**
 * Create a new task with initial metadata.
 */
export function createTask(params: {
  leftFile: string
  rightFile?: string
  keyColumns: string[]
  labelColumn?: string
  operation?: 'intersect' | 'intersection' | 'union' | 'union-count' | 'match' | 'matching'
  engine?: string
  recommendedEngine?: string
  recommendationReason?: string
  peerCount?: number
  role?: string
  host?: string
  port?: number
  autoPeer?: boolean
}): TaskMeta {
  const taskId = generateTaskId()
  const meta: TaskMeta = {
    taskId,
    status: 'pending',
    createdAt: new Date().toISOString(),
    leftFile: params.leftFile,
    rightFile: params.rightFile,
    keyColumns: params.keyColumns,
    labelColumn: params.labelColumn,
    operation: params.operation || 'intersect',
    engine: params.engine || 'auto',
    recommendedEngine: params.recommendedEngine,
    recommendationReason: params.recommendationReason,
    peerCount: params.peerCount,
    role: params.role || 'receiver',
    host: params.host || '127.0.0.1',
    port: params.port || 1212,
    autoPeer: params.autoPeer ?? true,
    stages: [
      { name: 'normalize_left', status: 'pending' },
      { name: 'normalize_right', status: 'pending' },
      { name: 'plan', status: 'pending' },
      { name: 'run', status: 'pending' },
      { name: 'report', status: 'pending' },
    ],
    outputFiles: [],
  }
  writeTaskMeta(meta)
  return meta
}

/**
 * Update a stage within the task meta.
 */
export function updateStage(
  taskId: string,
  stageName: string,
  update: Partial<StageInfo>,
): TaskMeta | null {
  const meta = readTaskMeta(taskId)
  if (!meta) return null
  const stage = meta.stages.find((s) => s.name === stageName)
  if (stage) {
    Object.assign(stage, update)
  }
  writeTaskMeta(meta)
  return meta
}

/**
 * Update task status and optionally other fields.
 */
export function updateTask(
  taskId: string,
  update: Partial<Pick<TaskMeta, 'status' | 'completedAt' | 'duration' | 'error' | 'engine' | 'requestedEngine' | 'actualEngine' | 'recommendedEngine' | 'recommendationReason' | 'leftSize' | 'rightSize' | 'intersectionSize' | 'unionSize' | 'matchSize' | 'outputFiles' | 'timing' | 'protocol'>>,
): TaskMeta | null {
  const meta = readTaskMeta(taskId)
  if (!meta) return null
  if (update.status) meta.status = update.status
  if (update.completedAt !== undefined) meta.completedAt = update.completedAt
  if (update.duration !== undefined) meta.duration = update.duration
  if (update.error !== undefined) meta.error = update.error
  if (update.engine !== undefined) meta.engine = update.engine
  if (update.requestedEngine !== undefined) meta.requestedEngine = update.requestedEngine
  if (update.actualEngine !== undefined) meta.actualEngine = update.actualEngine
  if (update.recommendedEngine !== undefined) meta.recommendedEngine = update.recommendedEngine
  if (update.recommendationReason !== undefined) meta.recommendationReason = update.recommendationReason
  if (update.leftSize !== undefined) meta.leftSize = update.leftSize
  if (update.rightSize !== undefined) meta.rightSize = update.rightSize
  if (update.intersectionSize !== undefined) meta.intersectionSize = update.intersectionSize
  if (update.unionSize !== undefined) meta.unionSize = update.unionSize
  if (update.matchSize !== undefined) meta.matchSize = update.matchSize
  if (update.outputFiles !== undefined) meta.outputFiles = update.outputFiles
  if (update.timing !== undefined) meta.timing = update.timing
  if (update.protocol !== undefined) meta.protocol = { ...meta.protocol, ...update.protocol }
  writeTaskMeta(meta)
  return meta
}

/**
 * List all tasks, optionally filtered by status.
 */
export function listTasks(filterStatus?: string): TaskMeta[] {
  const tasksDir = path.join(PROJECT_ROOT, 'runs', 'tasks')
  if (!fs.existsSync(tasksDir)) return []

  const tasks: TaskMeta[] = []
  const entries = fs.readdirSync(tasksDir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const meta = readTaskMeta(entry.name)
    if (meta) {
      if (filterStatus && meta.status !== filterStatus) continue
      tasks.push(meta)
    }
  }
  // Sort by createdAt descending (newest first)
  tasks.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  return tasks
}

/**
 * Get task output log path.
 */
export function getTaskLogPath(taskId: string): string {
  return path.join(taskDir(taskId), 'output.log')
}

/**
 * Read task log content.
 */
export function readTaskLog(taskId: string, tail?: number): string | null {
  const logPath = getTaskLogPath(taskId)
  if (!fs.existsSync(logPath)) return null
  const content = fs.readFileSync(logPath, 'utf-8')
  if (tail && tail > 0) {
    const lines = content.split('\n')
    return lines.slice(-tail).join('\n')
  }
  return content
}

/**
 * Delete a single task (directory on disk).
 */
export function deleteTask(taskId: string): boolean {
  const dir = taskDir(taskId)
  if (!fs.existsSync(dir)) return false
  fs.rmSync(dir, { recursive: true, force: true })
  return true
}

/**
 * Delete all tasks (all task directories).
 */
export function deleteAllTasks(): number {
  const tasksDir = path.join(PROJECT_ROOT, 'runs', 'tasks')
  if (!fs.existsSync(tasksDir)) return 0
  let count = 0
  const entries = fs.readdirSync(tasksDir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const dir = path.join(tasksDir, entry.name)
    fs.rmSync(dir, { recursive: true, force: true })
    count++
  }
  return count
}

/**
 * Read raw file content for preview (limited to safe extensions and max size).
 */
export function readPreviewFile(taskId: string, filename: string): string | null {
  // Security: prevent path traversal
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) return null
  const filePath = path.join(taskDir(taskId), filename)
  if (!fs.existsSync(filePath)) return null
  const stat = fs.statSync(filePath)
  // Max 10MB for preview
  if (stat.size > 10 * 1024 * 1024) return null
  return fs.readFileSync(filePath, 'utf-8')
}

/**
 * Resolve project root (for use by executor).
 */
export function getProjectRoot(): string {
  return PROJECT_ROOT
}
