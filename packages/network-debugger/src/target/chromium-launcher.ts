import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { accessSync, constants as fsConstants } from 'node:fs'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import WebSocket from 'ws'

const CHROME_START_TIMEOUT_MS = 10_000
const CDP_REQUEST_TIMEOUT_MS = 5_000
const DEFAULT_PROFILE_DIR_NAME = 'node-network-devtools-chrome-profile'

export interface ChromiumLaunchDependencies {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  homeDir?: string
  tempDir?: string
  existsExecutable?: (candidate: string) => boolean
  spawn?: (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess
  fetch?: typeof globalThis.fetch
  readFile?: (path: string, encoding: 'utf8') => Promise<string>
  mkdir?: (path: string, options: { recursive: true }) => Promise<string | undefined>
  mkdtemp?: (prefix: string) => Promise<string>
  cdpCall?: (
    wsUrl: string,
    method: string,
    params?: Record<string, unknown>
  ) => Promise<Record<string, unknown>>
}

function defaultExistsExecutable(candidate: string): boolean {
  try {
    accessSync(candidate, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

function isDisabledBrowserOverride(value: string | undefined): boolean {
  if (!value) return false
  const normalized = value.trim().toLowerCase()
  return normalized === 'none' || normalized === 'system' || normalized === 'false'
}

export function toLocalDevtoolsFrontendUrl(
  chromeHost: string,
  frontendUrl: string
): string | undefined {
  let parsed: URL
  try {
    parsed = new URL(frontendUrl)
  } catch {
    return undefined
  }
  if (parsed.protocol !== 'devtools:') return undefined

  // Map devtools://devtools/bundled/inspector.html?... -> http://<chromeHost>/devtools/inspector.html?...
  let pagePath = parsed.pathname.replace(/^\/+/, '')
  if (pagePath.startsWith('bundled/')) {
    pagePath = pagePath.slice('bundled/'.length)
  } else if (pagePath.startsWith('devtools/bundled/')) {
    pagePath = pagePath.slice('devtools/bundled/'.length)
  }
  if (!pagePath) pagePath = 'inspector.html'

  return `http://${chromeHost}/devtools/${pagePath}${parsed.search}`
}

function candidateExecutables(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string
): readonly string[] {
  if (platform === 'darwin') {
    const appPaths = [
      'Google Chrome.app/Contents/MacOS/Google Chrome',
      'Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      'Chromium.app/Contents/MacOS/Chromium',
      'Brave Browser.app/Contents/MacOS/Brave Browser'
    ]
    return [
      ...appPaths.map((relative) => join('/Applications', relative)),
      ...appPaths.map((relative) => join(home, 'Applications', relative))
    ]
  }

  if (platform === 'win32') {
    const roots = [env.LOCALAPPDATA, env.PROGRAMFILES, env['PROGRAMFILES(X86)']].filter(
      (value): value is string => Boolean(value)
    )
    const relativePaths = [
      'Google\\Chrome\\Application\\chrome.exe',
      'Microsoft\\Edge\\Application\\msedge.exe',
      'Chromium\\Application\\chrome.exe',
      'BraveSoftware\\Brave-Browser\\Application\\brave.exe'
    ]
    return roots.flatMap((root) => relativePaths.map((relative) => join(root, relative)))
  }

  const pathEntries = (env.PATH ?? '').split(delimiter).filter(Boolean)
  const names = [
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
    'microsoft-edge',
    'brave-browser'
  ]
  return pathEntries.flatMap((dir) => names.map((name) => join(dir, name)))
}

export function findChromiumExecutable(deps: ChromiumLaunchDependencies = {}): string | undefined {
  const env = deps.env ?? process.env
  const override = env.NND_BROWSER_PATH ?? env.CHROME_PATH
  if (isDisabledBrowserOverride(override)) return undefined

  const existsExecutable = deps.existsExecutable ?? defaultExistsExecutable
  if (override?.trim()) {
    return existsExecutable(override.trim()) ? override.trim() : undefined
  }

  const platform = deps.platform ?? process.platform
  const home = deps.homeDir ?? homedir()
  for (const candidate of candidateExecutables(platform, env, home)) {
    if (existsExecutable(candidate)) return candidate
  }
  return undefined
}

async function defaultCdpCall(
  wsUrl: string,
  method: string,
  params: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl)
    let settled = false
    const timer = setTimeout(() => {
      finish(() => {
        socket.terminate()
        reject(new Error(`CDP request ${method} timed out after ${CDP_REQUEST_TIMEOUT_MS}ms.`))
      })
    }, CDP_REQUEST_TIMEOUT_MS)

    const finish = (action: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      action()
    }

    socket.once('error', (error) => finish(() => reject(error)))
    socket.once('open', () => {
      socket.send(JSON.stringify({ id: 1, method, params }))
    })
    socket.on('message', (raw) => {
      let message: { id?: number; result?: Record<string, unknown>; error?: { message?: string } }
      try {
        message = JSON.parse(raw.toString())
      } catch {
        return
      }
      if (message.id !== 1) return
      finish(() => {
        socket.close()
        if (message.error) {
          reject(new Error(message.error.message ?? `CDP ${method} failed.`))
          return
        }
        resolve(message.result ?? {})
      })
    })
  })
}

async function tryReuseRunningChromium(
  profileDir: string,
  frontendUrl: string,
  deps: ChromiumLaunchDependencies
): Promise<boolean> {
  const readText = deps.readFile ?? ((path, encoding) => readFile(path, encoding))
  const fetchImpl = deps.fetch ?? globalThis.fetch
  const cdpCall = deps.cdpCall ?? defaultCdpCall

  let rawPortFile: string
  try {
    rawPortFile = await readText(join(profileDir, 'DevToolsActivePort'), 'utf8')
  } catch {
    return false
  }

  const lines = rawPortFile
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const port = Number(lines[0])
  const browserPath = lines[1]
  if (!Number.isInteger(port) || port <= 0 || !browserPath?.startsWith('/')) {
    return false
  }

  const chromeHost = `127.0.0.1:${port}`
  const localUrl = toLocalDevtoolsFrontendUrl(chromeHost, frontendUrl)
  if (!localUrl) return false

  try {
    const versionResponse = await fetchImpl(`http://${chromeHost}/json/version`, {
      signal: AbortSignal.timeout(1_500)
    })
    if (!versionResponse.ok) return false
  } catch {
    return false
  }

  const browserWs = `ws://${chromeHost}${browserPath}`
  try {
    const created = await cdpCall(browserWs, 'Target.createTarget', { url: localUrl })
    if (typeof created.targetId === 'string') {
      await cdpCall(browserWs, 'Target.activateTarget', { targetId: created.targetId }).catch(
        () => undefined
      )
    }
    return true
  } catch {
    return false
  }
}

function waitForBrowserEndpoint(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let stderrText = ''
    let settled = false
    const timer = setTimeout(() => {
      finish(() =>
        reject(new Error(`Timed out waiting for Chromium DevTools endpoint.\n${stderrText}`))
      )
    }, CHROME_START_TIMEOUT_MS)

    const finish = (action: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stderr?.off('data', onData)
      child.off('error', onError)
      child.off('exit', onExit)
      action()
    }

    const onData = (chunk: Buffer | string) => {
      stderrText += chunk.toString()
      const match = stderrText.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (match) finish(() => resolve(match[1]))
    }
    const onError = (error: Error) => finish(() => reject(error))
    const onExit = (code: number | null, signal: NodeJS.Signals | null) =>
      finish(() =>
        reject(
          new Error(
            `Chromium exited before publishing DevTools endpoint (code=${code}, signal=${signal}).`
          )
        )
      )

    child.stderr?.on('data', onData)
    child.once('error', onError)
    child.once('exit', onExit)
  })
}

async function spawnAndNavigateChromium(
  executable: string,
  profileDir: string,
  frontendUrl: string,
  deps: ChromiumLaunchDependencies
): Promise<void> {
  const spawnImpl = deps.spawn ?? nodeSpawn
  const fetchImpl = deps.fetch ?? globalThis.fetch
  const cdpCall = deps.cdpCall ?? defaultCdpCall

  const child = spawnImpl(
    executable,
    [
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--new-window',
      'about:blank'
    ],
    {
      detached: true,
      stdio: ['ignore', 'ignore', 'pipe']
    }
  )

  try {
    const browserWs = await waitForBrowserEndpoint(child)
    const chromeHost = new URL(browserWs).host
    const localUrl = toLocalDevtoolsFrontendUrl(chromeHost, frontendUrl)
    if (!localUrl) {
      throw new Error(`Could not map frontend URL for Chromium: ${frontendUrl}`)
    }

    const listResponse = await fetchImpl(`http://${chromeHost}/json/list`, {
      signal: AbortSignal.timeout(CDP_REQUEST_TIMEOUT_MS)
    })
    if (!listResponse.ok) {
      throw new Error(`Chromium /json/list returned HTTP ${listResponse.status}.`)
    }
    const targets = (await listResponse.json()) as Array<{
      type?: string
      webSocketDebuggerUrl?: string
    }>
    const pageTarget = targets.find(
      (candidate) => candidate.type === 'page' && typeof candidate.webSocketDebuggerUrl === 'string'
    )

    if (pageTarget?.webSocketDebuggerUrl) {
      const navResult = await cdpCall(pageTarget.webSocketDebuggerUrl, 'Page.navigate', {
        url: localUrl
      })
      if (typeof navResult.errorText === 'string' && navResult.errorText) {
        throw new Error(`Chromium failed to navigate to DevTools frontend: ${navResult.errorText}`)
      }
    } else {
      await cdpCall(browserWs, 'Target.createTarget', { url: localUrl })
    }
  } finally {
    // Release all Node handles so the browser has an independent lifecycle and
    // never blocks the application or triggers unsettled top-level await.
    child.stderr?.destroy()
    child.unref?.()
  }
}

export async function launchChromiumDevtools(
  frontendUrl: string,
  deps: ChromiumLaunchDependencies = {}
): Promise<boolean> {
  if (!frontendUrl.startsWith('devtools://')) return false
  const executable = findChromiumExecutable(deps)
  if (!executable) return false

  const baseTempDir = deps.tempDir ?? tmpdir()
  const mkdirImpl = deps.mkdir ?? mkdir
  const mkdtempImpl = deps.mkdtemp ?? mkdtemp
  const sharedProfileDir = join(baseTempDir, DEFAULT_PROFILE_DIR_NAME)

  await mkdirImpl(sharedProfileDir, { recursive: true })
  if (await tryReuseRunningChromium(sharedProfileDir, frontendUrl, deps)) {
    return true
  }

  try {
    await spawnAndNavigateChromium(executable, sharedProfileDir, frontendUrl, deps)
    return true
  } catch {
    // A concurrent launch or locked profile can cause the first spawn to exit
    // without publishing a port; fall back to an isolated temporary profile.
    const isolatedProfileDir = await mkdtempImpl(join(baseTempDir, 'node-network-devtools-chrome-'))
    await spawnAndNavigateChromium(executable, isolatedProfileDir, frontendUrl, deps)
    return true
  }
}
