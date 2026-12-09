import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

const windows = process.platform === 'win32'
const backendEnv = loadBackendEnv()
const commands = [
  ['backend', 'dotnet', ['run', '--project', 'backend/FurnaView.Api', '--no-launch-profile', '--urls', 'http://localhost:5080'], backendEnv],
  ['frontend', 'npm', ['run', 'dev', '--prefix', 'frontend']],
]

let stopping = false
const children = commands.map(([name, command, args, env]) => {
  // Windows needs a shell to launch npm; these command strings contain no user input.
  const child = spawn(windows ? [command, ...args].join(' ') : command, windows ? [] : args, {
    stdio: 'inherit', shell: windows, detached: !windows, env,
  })

  child.on('error', (error) => {
    console.error(`${name} failed to start: ${error.message}`)
    stop(1)
  })
  child.on('exit', (code) => {
    if (!stopping) {
      console.error(`${name} stopped; shutting down the other server.`)
      stop(code || 1)
    }
  })

  return child
})

function loadBackendEnv() {
  let local = {}
  try {
    local = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  // Let explicitly exported variables override local settings without passing .env to Vite.
  return { ASPNETCORE_ENVIRONMENT: 'Development', ...local, ...process.env }
}

function stop(code = 0) {
  if (stopping) return
  stopping = true
  process.exitCode = code

  for (const child of children) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) continue
    if (windows) {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      try { process.kill(-child.pid, 'SIGTERM') } catch { /* Process already stopped. */ }
    }
  }
}

process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())
