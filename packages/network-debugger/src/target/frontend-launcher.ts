import open from 'open'
import type { DevtoolsTarget } from '../adapters/types'
import { launchChromiumDevtools, type ChromiumLaunchDependencies } from './chromium-launcher'

export function getDevtoolsFrontendUrl(target: DevtoolsTarget): string | undefined {
  return target.devtoolsFrontendUrlCompat ?? target.devtoolsFrontendUrl
}

export interface OpenDevtoolsDependencies extends ChromiumLaunchDependencies {
  launchChromium?: (frontendUrl: string, deps?: ChromiumLaunchDependencies) => Promise<boolean>
}

async function openWithSystemLauncher(frontendUrl: string): Promise<void> {
  const isDevtoolsScheme = frontendUrl.startsWith('devtools://')
  const useChromeApp = isDevtoolsScheme && Boolean(open.apps?.chrome)
  const launcher = await open(frontendUrl, {
    wait: false,
    ...(useChromeApp ? { app: { name: open.apps.chrome } } : {})
  })

  // `open(..., { wait: false })` calls `subprocess.unref()`. If the process has
  // already exited or spawned, settle immediately; otherwise temporarily ref
  // only while waiting for the launch event so top-level await cannot exit
  // unsettled, then unref again so the browser lifecycle stays independent.
  if (process.platform === 'darwin') {
    if (launcher.exitCode !== null) {
      if (launcher.exitCode === 0) return
      throw new Error(`macOS could not open the DevTools URL (exit ${launcher.exitCode}).`)
    }
    launcher.ref?.()
    try {
      await new Promise<void>((resolve, reject) => {
        launcher.once('error', reject)
        launcher.once('close', (code) => {
          if (code === 0) resolve()
          else reject(new Error(`macOS could not open the DevTools URL (exit ${code}).`))
        })
      })
    } finally {
      launcher.unref?.()
    }
    return
  }

  if (launcher.pid !== undefined) return
  launcher.ref?.()
  try {
    await new Promise<void>((resolve, reject) => {
      launcher.once('error', reject)
      launcher.once('spawn', resolve)
    })
  } finally {
    launcher.unref?.()
  }
}

export async function openDevtoolsTarget(
  target: DevtoolsTarget,
  deps: OpenDevtoolsDependencies = {}
): Promise<void> {
  const frontendUrl = getDevtoolsFrontendUrl(target)
  if (!frontendUrl) {
    throw Object.assign(new Error('The selected target does not expose a DevTools frontend URL.'), {
      code: 'NND_FRONTEND_URL_UNAVAILABLE'
    })
  }

  // Modern Chrome/Chromium blocks external OS launches to `devtools://` URLs
  // (redirecting them to chrome://newtab/). Launch or reuse a lightweight
  // Chromium DevTools window via its local bundled frontend first, and fall
  // back to the system launcher when no Chromium binary is available.
  const launchChromium = deps.launchChromium ?? launchChromiumDevtools
  if (frontendUrl.startsWith('devtools://')) {
    try {
      const launched = await launchChromium(frontendUrl, deps)
      if (launched) return
    } catch {
      // Fall back to system opener if direct Chromium launch fails.
    }
  }

  await openWithSystemLauncher(frontendUrl)
}
