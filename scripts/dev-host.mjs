#!/usr/bin/env node
/**
 * Dev runner: Vite with hot reload, fronted by `zem-web`.
 *
 * The page is served by zem-web, and everything it asks for goes through it —
 * the app and its pane bundles from Vite, the host surface from zem-web
 * itself, and `/api` + `/ws` from the server zem-web is connected to. The HMR
 * socket is tunnelled as well, so saving a file still reloads the page.
 *
 *   node scripts/dev-host.mjs [extra zem-web flags]
 *
 * Ports: `VITE_PORT` (1420, the port apps/web/vite.config.ts pins) and
 * `ZEM_WEB_PORT` (50052). Extra arguments go to zem-web, e.g.
 * `--api-proxy http://127.0.0.1:50051`.
 */

import { spawn } from 'node:child_process'
import { createConnection } from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(root, 'apps/web')
const vitePort = Number(process.env.VITE_PORT ?? 1420)
const zemWebPort = Number(process.env.ZEM_WEB_PORT ?? 50052)
const extra = process.argv.slice(2)

/** Every child, and a promise for each one's exit. */
const children = []
const exits = []
let shuttingDown = false

/** Write a child's output one prefixed line at a time, so the two never mix. */
function prefix(name, stream, target) {
  let pending = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk) => {
    pending += chunk
    const lines = pending.split('\n')
    pending = lines.pop() ?? ''
    for (const line of lines) target.write(`${name} ${line}\n`)
  })
  stream.on('end', () => {
    if (pending) target.write(`${name} ${pending}\n`)
  })
}

function start(name, command, args, cwd) {
  const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
  children.push(child)
  exits.push(new Promise((done) => child.once('exit', done)))
  prefix(name, child.stdout, process.stdout)
  prefix(name, child.stderr, process.stderr)
  child.on('exit', (code, signal) => {
    if (shuttingDown) return
    console.error(`${name} exited (${signal ?? code}) — stopping the other process too`)
    shutdown(typeof code === 'number' ? code : 1)
  })
  return child
}

function shutdown(code) {
  if (shuttingDown) return
  shuttingDown = true
  for (const child of children) child.kill('SIGTERM')

  // A child that ignores SIGTERM must not keep this runner alive.
  const force = setTimeout(() => {
    for (const child of children) child.kill('SIGKILL')
  }, 2000)

  Promise.all(exits).then(() => {
    clearTimeout(force)
    process.exit(code)
  })
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

/** Resolve once something accepts connections on a loopback port. */
function waitForPort(port, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  return new Promise((ready, fail) => {
    const attempt = () => {
      const socket = createConnection({ port, host: '127.0.0.1' })
      socket.once('connect', () => {
        socket.destroy()
        ready()
      })
      socket.once('error', () => {
        socket.destroy()
        if (Date.now() > deadline) {
          fail(new Error(`nothing is listening on 127.0.0.1:${port}`))
        } else {
          setTimeout(attempt, 200)
        }
      })
    }
    attempt()
  })
}

console.log(`vite      http://127.0.0.1:${vitePort}  (dev server, fronted by zem-web)`)
// Vite's default host is `localhost`, which resolves to ::1 on some machines —
// and zem-web would then have nothing to forward to on 127.0.0.1.
start(
  'vite',
  process.execPath,
  [
    resolve(webDir, 'node_modules/vite/bin/vite.js'),
    '--host',
    '127.0.0.1',
    '--port',
    String(vitePort),
  ],
  webDir,
)

// Starting zem-web only once Vite answers keeps its first requests from
// meeting a 502, and makes a port clash obvious in one place.
try {
  await waitForPort(vitePort)
} catch (error) {
  console.error(`${error.message} — is something else on that port?`)
  shutdown(1)
}

start(
  'zem-web',
  'cargo',
  [
    'run',
    '-p',
    'zem-web',
    '--',
    '--port',
    String(zemWebPort),
    '--dev-proxy',
    `http://127.0.0.1:${vitePort}`,
    ...extra,
  ],
  root,
)

console.log(`zem-web   http://127.0.0.1:${zemWebPort}  ← open this one`)
console.log('          first run: add the local server once in the app — the host keeps the list')
