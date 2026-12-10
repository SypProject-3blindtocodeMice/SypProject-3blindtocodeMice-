import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

const windows = process.platform === 'win32'
const repo = new URL('../', import.meta.url)
const apiProject = 'backend/FurnaView.Api'
const backendEnv = loadBackendEnv()
prepareDevelopmentDatabase(backendEnv)

const commands = [
  ['backend', 'dotnet', ['run', '--project', apiProject, '--no-launch-profile', '--urls', 'http://localhost:5080'], backendEnv],
  ['frontend', 'npm', ['run', 'dev', '--prefix', 'frontend']],
]

let stopping = false
const children = commands.map(([name, command, args, env]) => {
  // Windows needs a shell to launch npm; these command strings contain no user input.
  const child = spawn(windows ? [command, ...args].join(' ') : command, windows ? [] : args, {
    cwd: repo, stdio: 'inherit', shell: windows, detached: !windows, env,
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

function prepareDevelopmentDatabase(env) {
  const settings = Object.entries(env).map(([name, value]) => [name.toUpperCase(), value])
  const customEnvironment = settings.some(([name, value]) =>
    /^(ASPNETCORE|DOTNET)_ENVIRONMENT$/.test(name) && value && value !== 'Development')
  const customDatabase = settings.some(([name]) =>
    /^(?:(?:(?:ASPNETCORE|DOTNET)_)?CONNECTIONSTRINGS(?:__|:)|[A-Z]+CONNSTR_)PROJECTDATABASE$/.test(name) ||
    /^(ASPNETCORE|DOTNET)_CONTENTROOT$/.test(name))
  if (customEnvironment || customDatabase) {
    console.log('Skipping automatic database migration for custom backend settings. Apply migrations explicitly before using project storage.')
    return
  }

  console.log('Preparing the local development database…')
  runDotnet(['tool', 'restore'], env)
  // EF needs project metadata before its implicit build can run on a clean checkout.
  runDotnet(['restore', apiProject], env)
  runDotnet(['ef', 'database', 'update', '--project', apiProject, '--', '--environment', 'Development'], env)
}

function runDotnet(args, env) {
  const result = spawnSync('dotnet', args, { cwd: repo, env, stdio: 'inherit' })
  if (result.status === 0) return
  console.error(`Database setup failed (${['dotnet', ...args].join(' ')}): ${result.error?.message ?? result.signal ?? `exit code ${result.status}`}. Servers were not started.`)
  process.exit(result.status ?? 1)
}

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
