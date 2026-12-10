# Node Network Devtools

Inspect outbound Node.js network traffic in Chrome DevTools’ Network panel.
V2 adds the `nnd` CLI, Session recording, HAR export, replay, and Mock while
keeping the V1 `register()` entry point. For an app pinned to `node-network-devtools@1`,
see the [V1 README](https://github.com/GrinZero/node-network-devtools/tree/v1.0.30#readme).

V2 selects one backend per process.

- **Auto** (default) prefers Native on Node 24.7+ when the Inspector meets the
  required capabilities, and otherwise reports why it selects Legacy.
- **Native** connects directly to Node’s experimental Network Inspector and
  leaves the application’s networking APIs intact.
- **Legacy** preserves V1-style inspection and provides request bodies,
  WebSocket frames, SSE messages from Fetch, and Mock.

## Requirements

- Node.js `>=18.18`.
- Native mode requires a Node release with
  `--experimental-network-inspection`; use `nnd doctor` to inspect the exact
  runtime capability matrix.
- Node 18 and 20 are retained as compatibility lanes even though they are EOL.
- `undici@^6` is a peer dependency so the opt-in Legacy hook observes the same
  package instance as the application. Package managers that disable automatic
  peer installation must install it explicitly, even when that hook stays off.

## Install

```bash
npm install -D node-network-devtools@2
```

## Zero-code CLI

```bash
npx nnd dev src/app.js
```

Paste the printed `devtools://devtools/bundled/inspector.html?…` URL into Chrome’s
address bar. Open **Network** and trigger an outbound request in the app.
When the CLI starts Node Inspector, attach DevTools to resume your entry point,
or add `--no-wait` to start immediately. Add `--open` to launch DevTools
automatically. On macOS, automatic opening uses Google Chrome.

```bash
npm install -D tsx
npx nnd dev --runner tsx src/app.ts -- --port 3000
npx nnd doctor --json
```

`nnd dev` accepts CJS, ESM, and TypeScript entry points, including compiled Nest
applications. Use `--watch` to restart on changes. Use the CLI on an application
entry without a `register()` call.

With Native `--watch`, Node 24.14.0 can replace the default port `0` with `9229`.
The restart flow with a dynamically assigned port was verified on Node 24.16.0.

## Library API

```ts
import { register } from 'node-network-devtools'

const registration = register({
  mode: 'auto',
  requiredCapabilities: ['responseBody'],
  inspector: { host: '127.0.0.1', port: 0 },
  devtools: { open: false }
})

const ready = await registration.ready
console.log(ready.mode, ready.target, ready.capabilities, ready.fallbackReason)

// Start your application here. Dispose in its shutdown handler.
await registration.dispose()
```

Existing V1 applications can keep their usual start command, automatic DevTools
opening, and callable cleanup.

```ts
const unregister = register()
// Call unregister() during shutdown.
```

Set `mode: 'legacy'` for the V1 capture behavior. Library calls default to
`devtools.open: true`. Set `devtools.open: false` to capture without opening a
browser. The old `autoOpenDevtool` spelling still works. If no mode is explicit,
V1’s top-level `intercept` and `serverPort` options select
Legacy so their settings apply. The old `port` option is accepted for migration
because application traffic now reaches the target over child-process IPC.

Equal repeated registrations return the same handle. A conflicting concurrent
registration fails with `NND_ALREADY_REGISTERED`.

## Backend capabilities

| Capability             | Native                  | Legacy |
| ---------------------- | ----------------------- | ------ |
| HTTP / HTTPS lifecycle | Yes                     | Yes    |
| Fetch lifecycle        | Runtime-dependent       | Yes    |
| HTTP/2                 | Node 22.20+ (22.x only) | No     |
| Response bodies        | Runtime-dependent       | Yes    |
| Request bodies         | Not advertised          | Yes    |
| WebSocket lifecycle    | Runtime-dependent       | Yes    |
| WebSocket frames       | No                      | Yes    |
| SSE messages           | No                      | Yes    |
| Initiator stack        | Yes                     | Yes    |
| Request/response Mock  | No                      | Yes    |

Native capabilities are probed from the running Node version and Inspector API;
the package does not pretend missing upstream features exist. Forced Native
fails when requirements cannot be met. Auto prefers a proven Native baseline
and otherwise exposes a structured Legacy fallback reason.

Node 22 can expose Native HTTP response bodies while returning an empty Fetch
body. Because `responseBody` covers all advertised transports, the package
conservatively reports that capability as false on Node 22 and enables it only
on the verified Node 24+ baseline.

Native HTTP/2 is conservatively allowlisted only for Node 22.20+ releases in
the 22.x line. A non-empty h2c lifecycle passed on Node 22.22.3, while consuming
a non-empty response with `setEncoding()` crashes the upstream experimental
Inspector on Node 24.16.0 and 26.8.1 with `Missing dataLength`. Other and future
majors remain reported as unsupported until independently verified. Legacy does
not capture HTTP/2.

Legacy interception can be narrowed:

```ts
register({
  mode: 'legacy',
  legacy: {
    intercept: { normal: true, fetch: true, undici: { fetch: true } }
  }
})
```

## Session, HAR, and Replay

Record either backend to a portable Session directory and optionally export HAR
during disposal:

```ts
const registration = register({
  session: {
    directory: '.nnd/sessions/run-001',
    har: true
  }
})

const ready = await registration.ready
console.log(ready.session)
await registration.dispose()
```

The directory contains `manifest.json`, `events.ndjson`, and external files in
`bodies/`. Existing W3C `traceparent`/`tracestate` headers are correlated in the
manifest and HAR without injecting or modifying tracing headers.

Session APIs are also exported directly:

```ts
import { buildHar, exportHar, replay, SessionRecorder } from 'node-network-devtools'

await exportHar('.nnd/sessions/run-001', 'capture.har')
const plan = await replay('capture.har', { dryRun: true })
const result = await replay('.nnd/sessions/run-001')
```

Replay accepts a Session directory, HAR file, or HAR object. It only reissues
HTTP(S), uses manual redirect handling, and removes hop-by-hop plus runtime-owned
`Host`/`Content-Length` headers. The CLI exposes the same operation:

```bash
npx nnd replay --dry-run --json capture.har
npx nnd replay --stop-on-error .nnd/sessions/run-001
```

## Legacy-only Mock

```ts
const registration = register({
  mode: 'auto',
  legacy: {
    mock: [
      {
        id: 'fixture',
        match: {
          url: 'https://api.example.test/v1/*',
          method: 'POST',
          headers: { 'x-test-mode': 'mock' }
        },
        response: {
          status: 201,
          headers: { 'content-type': 'application/json' },
          body: '{"mocked":true}'
        }
      }
    ]
  }
})
```

URL matchers support `*` globs. Use `bodyBase64` for binary responses. Auto
selects Legacy with diagnostic `NND_AUTO_LEGACY_MOCK_REQUIRED`; forcing Native
with rules fails explicitly with `NND_NATIVE_MOCK_CONFLICT`. Mocked HTTP, HTTPS,
global Fetch, and opted-in `undici.fetch` responses still traverse the normal
Network capture lifecycle.

## Configuration file

`nnd.config.mjs`, `nnd.config.cjs`, and `nnd.config.json` are discovered in the
working directory. Precedence is CLI > `NND_*` environment > config file >
defaults.

```js
export default {
  mode: 'auto',
  open: false,
  wait: true,
  inspector: { host: '127.0.0.1', port: 0 },
  requiredCapabilities: ['responseBody'],
  session: { directory: '.nnd/sessions/local', har: true },
  legacy: { serverPort: 0 }
}
```

See the repository's
[v2 migration guide](https://github.com/GrinZero/node-network-devtools/blob/main/docs/v2-migration.md)
for old-option mappings and release compatibility details.
