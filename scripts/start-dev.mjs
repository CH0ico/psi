import { execFile, spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import net from 'node:net';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const dockerWaitMs = 45_000;

async function dockerReady() {
  try {
    await execFileAsync('docker', ['info'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function startDockerRuntime() {
  if (await dockerReady()) {
    console.log('[startup] Docker runtime is ready.');
    return true;
  }

  if (process.platform === 'darwin') {
    try {
      await execFileAsync('open', ['-a', 'OrbStack']);
      console.log('[startup] OrbStack is starting...');
    } catch {
      console.warn('[startup] OrbStack was not found. Docker engines may be unavailable.');
      return false;
    }
  } else {
    console.warn('[startup] Docker is not ready. Start Docker before using container engines.');
    return false;
  }

  const deadline = Date.now() + dockerWaitMs;
  while (Date.now() < deadline) {
    if (await dockerReady()) {
      console.log('[startup] Docker runtime is ready.');
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  console.warn('[startup] Docker did not become ready within 45s. Local engine remains available.');
  return false;
}

async function checkPythonRuntime() {
  try {
    await access(new URL('../.venv/bin/python', import.meta.url));
    console.log('[startup] Python virtual environment found.');
  } catch {
    console.warn('[startup] .venv/bin/python was not found. Python-backed tasks may fail.');
  }
}

const children = [];
function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: 'localhost', port });
    const finish = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(400, () => finish(false));
  });
}

async function startService(label, args, port) {
  if (await portOpen(port)) {
    console.log(`[startup] ${label} is already running on port ${port}.`);
    return;
  }
  const child = spawn(npmCommand, args, { stdio: 'inherit', env: process.env });
  child.on('exit', (code, signal) => {
    if (code && code !== 0) console.error(`[startup] ${label} exited with code ${code}.`);
    if (signal) console.error(`[startup] ${label} stopped by ${signal}.`);
  });
  children.push(child);
}

function stopServices() {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
}

process.on('SIGINT', () => { stopServices(); process.exit(130); });
process.on('SIGTERM', () => { stopServices(); process.exit(143); });

await Promise.all([startDockerRuntime(), checkPythonRuntime()]);
console.log('[startup] Starting Vite frontend and Express API...');
await Promise.all([
  startService('frontend', ['run', 'client:dev'], 5173),
  startService('api', ['run', 'server:dev'], 3001),
]);
