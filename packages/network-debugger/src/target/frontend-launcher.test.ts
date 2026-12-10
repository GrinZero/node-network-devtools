import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { DevtoolsTarget } from '../adapters/types'

const open = vi.hoisted(() => Object.assign(vi.fn(), { apps: { chrome: 'google chrome' } }))
vi.mock('open', () => ({ default: open }))

import { openDevtoolsTarget } from './frontend-launcher'

const target = (overrides: Partial<DevtoolsTarget> = {}): DevtoolsTarget => ({
  id: 'target',
  title: 'Node.js',
  type: 'node',
  url: 'file:///app.mjs',
  webSocketDebuggerUrl: 'ws://127.0.0.1:9229/target',
  discoveryUrl: 'http://127.0.0.1:9229/json/list',
  devtoolsFrontendUrl: 'devtools://devtools/bundled/js_app.html?ws=127.0.0.1:9229/target',
  ...overrides
})

const fallbackOptions = {
  wait: false,
  app: { name: 'google chrome' }
}

function fakeOpenLauncher(overrides: Record<string, unknown> = {}) {
  const launcher = Object.assign(new EventEmitter(), {
    exitCode: null,
    pid: undefined,
    ref: vi.fn(),
    unref: vi.fn(),
    ...overrides
  })
  if (launcher.exitCode === null && launcher.pid === undefined) {
    setImmediate(() => {
      launcher.emit('spawn')
      launcher.emit('close', 0)
    })
  }
  return launcher
}

describe('openDevtoolsTarget', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    open.mockImplementation(async () => fakeOpenLauncher())
  })

  test('uses direct Chromium launch for devtools:// URLs and skips system open', async () => {
    const launchChromium = vi.fn(async () => true)
    const frontendUrl = 'devtools://devtools/bundled/inspector.html?ws=127.0.0.1:9229/target'

    await openDevtoolsTarget(target({ devtoolsFrontendUrlCompat: frontendUrl }), { launchChromium })

    expect(launchChromium).toHaveBeenCalledWith(frontendUrl, { launchChromium })
    expect(open).not.toHaveBeenCalled()
  })

  test('falls back to system open when Chromium launcher returns false and prefers inspector.html', async () => {
    const frontendUrl = 'devtools://devtools/bundled/inspector.html?ws=127.0.0.1:9229/target'
    await openDevtoolsTarget(target({ devtoolsFrontendUrlCompat: frontendUrl }), {
      launchChromium: vi.fn(async () => false)
    })

    expect(open).toHaveBeenCalledWith(frontendUrl, fallbackOptions)
  })

  test('falls back to system open when Chromium launcher throws', async () => {
    await openDevtoolsTarget(target(), {
      launchChromium: vi.fn(async () => {
        throw new Error('chrome unavailable')
      })
    })

    expect(open).toHaveBeenCalledWith(
      'devtools://devtools/bundled/js_app.html?ws=127.0.0.1:9229/target',
      fallbackOptions
    )
  })

  test('uses the compatibility URL when it is the only frontend descriptor', async () => {
    const descriptor = target({
      devtoolsFrontendUrl: undefined,
      devtoolsFrontendUrlCompat: 'devtools://compat'
    })

    await openDevtoolsTarget(descriptor, { launchChromium: vi.fn(async () => false) })
    expect(open).toHaveBeenCalledWith('devtools://compat', fallbackOptions)
  })

  test('refs while awaiting fallback launcher exit and settles immediately if already exited', async () => {
    const alreadyDone = fakeOpenLauncher({ exitCode: 0, pid: 1234 })
    open.mockResolvedValueOnce(alreadyDone)

    await openDevtoolsTarget(target(), { launchChromium: vi.fn(async () => false) })
    expect(alreadyDone.ref).not.toHaveBeenCalled()

    const pending = fakeOpenLauncher()
    open.mockResolvedValueOnce(pending)
    await openDevtoolsTarget(target(), { launchChromium: vi.fn(async () => false) })
    expect(pending.ref).toHaveBeenCalledTimes(1)
    expect(pending.unref).toHaveBeenCalledTimes(1)
  })

  test('fails with a stable code when discovery exposes no frontend URL', async () => {
    await expect(
      openDevtoolsTarget(
        target({
          devtoolsFrontendUrl: undefined,
          devtoolsFrontendUrlCompat: undefined
        })
      )
    ).rejects.toMatchObject({ code: 'NND_FRONTEND_URL_UNAVAILABLE' })
    expect(open).not.toHaveBeenCalled()
  })
})
