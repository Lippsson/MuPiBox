// Voice control: runs a program as a child process of the server and hands over what it reports (one JSON object per line). It can be
// written to (one JSON object per line). When it ends (an error, a restart of the server) it is started again a few seconds later, then
// more slowly. `spawnFn` and the timers are for the tests.
'use strict'

const { spawn } = require('node:child_process')

/** One line of a program's output -> the report (an object with a text `event`), or null for anything that is not one. */
function readEvent(line) {
  let value
  try {
    value = JSON.parse(String(line))
  } catch {
    return null
  }
  return value && typeof value === 'object' && !Array.isArray(value) && typeof value.event === 'string' ? value : null
}

function createRunner({ command, args, onEvent, onExit = () => undefined, log = console, restart = true, spawnFn = spawn, setTimer = setTimeout, clearTimer = clearTimeout, now = Date.now }) {
  const state = { running: false, starts: 0, error: '' }
  let child = null
  let stopped = true
  let retry = null
  let delay = 3000

  const launch = () => {
    if (stopped) return
    state.starts++
    let buffer = ''
    const started = now()
    const proc = spawnFn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] })
    child = proc
    state.running = true
    proc.stdout.on('data', (data) => {
      buffer += data.toString('utf8')
      let at = buffer.indexOf('\n')
      while (at >= 0) {
        const line = buffer.slice(0, at).trim()
        buffer = buffer.slice(at + 1)
        const event = line ? readEvent(line) : null
        if (event) {
          if (event.event === 'error') state.error = String(event.code ?? '').slice(0, 160)
          try {
            onEvent(event)
          } catch (error) {
            log.warn(`[voice] handler failed: ${error?.message ?? error}`)
          }
        }
        at = buffer.indexOf('\n')
      }
    })
    proc.stderr?.on('data', (data) => {
      const text = data.toString('utf8').trim()
      if (text) state.error = text.split('\n').pop().slice(0, 160)
    })
    proc.stdin?.on('error', () => undefined)
    const ended = (reason, code) => {
      if (child !== proc) return
      child = null
      state.running = false
      if (stopped) return
      try {
        onExit(code)
      } catch (error) {
        log.warn(`[voice] exit handler failed: ${error?.message ?? error}`)
      }
      if (!restart || code === 0) {
        stopped = true
        return
      }
      // (it ran for a while: start again soon; it ended at once: more and more slowly)
      delay = now() - started > 60000 ? 3000 : Math.min(delay * 2, 5 * 60 * 1000)
      log.warn(`[voice] ended (${reason}) - started again in ${Math.round(delay / 1000)} s`)
      retry = setTimer(() => {
        retry = null
        launch()
      }, delay)
    }
    proc.on('error', (error) => {
      state.error = error.code === 'ENOENT' ? `${command} is not installed` : String(error.message ?? error)
      ended(state.error, 127)
    })
    proc.on('exit', (code, signal) => ended(signal ? `signal ${signal}` : `code ${code}`, code ?? 1))
  }

  return {
    start() {
      if (!stopped) return
      stopped = false
      delay = 3000
      state.error = ''
      launch()
    },
    /** Writes one JSON object to the program; false when it is not running. */
    send(object) {
      try {
        if (!child?.stdin?.writable) return false
        child.stdin.write(`${JSON.stringify(object)}\n`)
        return true
      } catch {
        return false
      }
    },
    stop() {
      stopped = true
      if (retry) clearTimer(retry)
      retry = null
      const proc = child
      if (!proc) return Promise.resolve()
      return new Promise((resolve) => {
        proc.once('exit', () => resolve())
        try {
          proc.kill('SIGTERM')
        } catch {
          resolve()
        }
        // (a child that does not leave: the next start must not wait for it)
        setTimer(() => resolve(), 2000)
      })
    },
    kill() {
      stopped = true
      try {
        child?.kill('SIGKILL')
      } catch {
        /* gone already */
      }
    },
    state: () => ({ ...state }),
  }
}

module.exports = { createRunner, readEvent }
