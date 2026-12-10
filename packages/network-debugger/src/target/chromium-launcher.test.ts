import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { describe, expect, test, vi } from 'vitest'
import {
  findChromiumExecutable,
  launchChromiumDevtools,
  toLocalDevtoolsFrontendUrl
} from './chromium-launcher'

function fakeChromeProcess(stderrLine?: string, exitCode?: number): ChildProcess {
  const child = new EventEmitter() as ChildProcess
  const stderr = Object.assign(new EventEmitter(), { destroy: vi.fn() })
  Object.assign(child, {
    stderr,
    unref: vi.fn(),
    ref: vi.fn()
  })
  setImmediate(() => {
    if (stderrLine) stderr.emit('data', Buffer.from(stderrLine))
    if (exitCode !== undefined) child.emit('exit', exitCode, null)
  })
  return child
}

describe('toLocalDevtoolsFrontendUrl', () => {
  test('maps bundled inspector.html and preserves query parameters', () => {
    expect(
      toLocalDevtoolsFrontendUrl(
        '127.0.0.1:51234',
        'devtools://devtools/bundled/inspector.html?experiments=true&v8only=true&ws=127.0.0.1:9229/id'
      )
    ).toBe(
      'http://127.0.0.1:51234/devtools/inspector.html?experiments=true&v8only=true&ws=127.0.0.1:9229/id'
    )
  })

  test('maps js_app.html and ignores non-devtools URLs', () => {
    expect(
      toLocalDevtoolsFrontendUrl(
        '127.0.0.1:51234',
        'devtools://devtools/bundled/js_app.html?ws=127.0.0.1:9229/id'
      )
    ).toBe('http://127.0.0.1:51234/devtools/js_app.html?ws=127.0.0.1:9229/id')
    expect(toLocalDevtoolsFrontendUrl('127.0.0.1:51234', 'https://example.com')).toBeUndefined()
  })
})

describe('findChromiumExecutable', () => {
  test('returns undefined when disabled via NND_BROWSER_PATH', () => {
    expect(
      findChromiumExecutable({
        env: { NND_BROWSER_PATH: 'system' },
        existsExecutable: () => true
      })
    ).toBeUndefined()
    expect(
      findChromiumExecutable({
        env: { NND_BROWSER_PATH: 'none' },
        existsExecutable: () => true
      })
    ).toBeUndefined()
  })

  test('uses explicit NND_BROWSER_PATH when executable exists', () => {
    expect(
      findChromiumExecutable({
        env: { NND_BROWSER_PATH: '/custom/chrome' },
        existsExecutable: (candidate) => candidate === '/custom/chrome'
      })
    ).toBe('/custom/chrome')
  })

  test('probes platform-specific Chromium locations', () => {
    expect(
      findChromiumExecutable({
        platform: 'darwin',
        env: {},
        homeDir: '/Users/tester',
        existsExecutable: (candidate) =>
          candidate === '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      })
    ).toBe('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')

    expect(
      findChromiumExecutable({
        platform: 'linux',
        env: { PATH: '/usr/local/bin:/usr/bin' },
        existsExecutable: (candidate) => candidate === '/usr/bin/chromium'
      })
    ).toBe('/usr/bin/chromium')
  })
})

describe('launchChromiumDevtools', () => {
  const frontendUrl =
    'devtools://devtools/bundled/inspector.html?experiments=true&v8only=true&ws=127.0.0.1:9229/target'

  test('reuses a running Chromium DevTools window via DevToolsActivePort', async () => {
    const cdpCall = vi.fn(async (_wsUrl: string, method: string) =>
      method === 'Target.createTarget' ? { targetId: 'tab-2' } : {}
    )
    const spawn = vi.fn()

    const launched = await launchChromiumDevtools(frontendUrl, {
      env: { NND_BROWSER_PATH: '/bin/chrome' },
      existsExecutable: () => true,
      tempDir: '/tmp',
      mkdir: vi.fn(async () => undefined),
      readFile: vi.fn(async () => '55555\n/devtools/browser/abc\n'),
      fetch: vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch,
      cdpCall,
      spawn
    })

    expect(launched).toBe(true)
    expect(spawn).not.toHaveBeenCalled()
    expect(cdpCall).toHaveBeenNthCalledWith(
      1,
      'ws://127.0.0.1:55555/devtools/browser/abc',
      'Target.createTarget',
      {
        url: 'http://127.0.0.1:55555/devtools/inspector.html?experiments=true&v8only=true&ws=127.0.0.1:9229/target'
      }
    )
    expect(cdpCall).toHaveBeenNthCalledWith(
      2,
      'ws://127.0.0.1:55555/devtools/browser/abc',
      'Target.activateTarget',
      { targetId: 'tab-2' }
    )
  })

  test('launches a fresh detached Chromium window, navigates to local frontend, and releases handles', async () => {
    const child = fakeChromeProcess(
      'DevTools listening on ws://127.0.0.1:54321/devtools/browser/xyz\n'
    )
    const spawn = vi.fn(() => child)
    const cdpCall = vi.fn(async () => ({ frameId: 'f1' }))

    const launched = await launchChromiumDevtools(frontendUrl, {
      env: { NND_BROWSER_PATH: '/bin/chrome' },
      existsExecutable: () => true,
      tempDir: '/tmp',
      mkdir: vi.fn(async () => undefined),
      readFile: vi.fn(async () => {
        throw new Error('ENOENT')
      }),
      fetch: vi.fn(
        async () =>
          new Response(
            JSON.stringify([
              { type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:54321/devtools/page/p1' }
            ]),
            { status: 200 }
          )
      ) as unknown as typeof fetch,
      cdpCall,
      spawn
    })

    expect(launched).toBe(true)
    expect(spawn).toHaveBeenCalledWith(
      '/bin/chrome',
      expect.arrayContaining(['--remote-debugging-port=0', 'about:blank']),
      expect.objectContaining({ detached: true, stdio: ['ignore', 'ignore', 'pipe'] })
    )
    expect(cdpCall).toHaveBeenCalledWith('ws://127.0.0.1:54321/devtools/page/p1', 'Page.navigate', {
      url: 'http://127.0.0.1:54321/devtools/inspector.html?experiments=true&v8only=true&ws=127.0.0.1:9229/target'
    })
    expect(child.stderr?.destroy).toHaveBeenCalled()
    expect(child.unref).toHaveBeenCalled()
  })

  test('falls back to an isolated profile when the shared profile exits early', async () => {
    const firstChild = fakeChromeProcess(undefined, 0)
    const secondChild = fakeChromeProcess(
      'DevTools listening on ws://127.0.0.1:59999/devtools/browser/iso\n'
    )
    const spawn = vi.fn().mockReturnValueOnce(firstChild).mockReturnValueOnce(secondChild)
    const cdpCall = vi.fn(async () => ({ frameId: 'f2' }))

    const launched = await launchChromiumDevtools(frontendUrl, {
      env: { NND_BROWSER_PATH: '/bin/chrome' },
      existsExecutable: () => true,
      tempDir: '/tmp',
      mkdir: vi.fn(async () => undefined),
      mkdtemp: vi.fn(async () => '/tmp/node-network-devtools-chrome-iso'),
      readFile: vi.fn(async () => {
        throw new Error('ENOENT')
      }),
      fetch: vi.fn(
        async () =>
          new Response(
            JSON.stringify([
              { type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:59999/devtools/page/p2' }
            ]),
            { status: 200 }
          )
      ) as unknown as typeof fetch,
      cdpCall,
      spawn
    })

    expect(launched).toBe(true)
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(spawn.mock.calls[1][1]).toContain(
      '--user-data-dir=/tmp/node-network-devtools-chrome-iso'
    )
  })

  test('returns false when no Chromium executable is found', async () => {
    const launched = await launchChromiumDevtools(frontendUrl, {
      env: {},
      existsExecutable: () => false
    })
    expect(launched).toBe(false)
  })
})
