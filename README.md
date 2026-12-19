# Node Network Devtools

Inspect outbound requests from a Node.js application in Chrome DevTools’ **Network** panel.

English | [简体中文](README-zh_CN.md)

[![npm downloads](https://img.shields.io/npm/dm/node-network-devtools?label=npm%20downloads)](https://www.npmjs.com/package/node-network-devtools)

Run `npx nnd dev src/app.js` to inspect requests without editing your app. V2 can use Node’s native inspector when available. For WebSocket frames, Fetch SSE messages, or mock responses, use `--mode legacy`. [See what works on each runtime](packages/network-debugger/README.md#backend-capabilities).

**Upstream work.** GrinZero shared this tool’s design on the first Node.js network inspection PR and later implemented HTTP request body inspection in Node.js core. [Node 26.1.0](https://github.com/nodejs/node/blob/e3f4eb22b868d343fac2114f60da3f41755fbe21/doc/changelogs/CHANGELOG_V26.md#L3408) fixed absolute URLs, and [Node 27 alpha](https://github.com/nodejs/node/blob/e3f4eb22b868d343fac2114f60da3f41755fbe21/doc/changelogs/CHANGELOG_V27.md#L125) added text request bodies for built-in HTTP clients. [See the DevTools test matrix](docs/test-evidence/v2/devtools-fixes/README.md). [Design discussion and Node.js releases](#from-this-tool-to-nodejs-core)

## Choose a version

| Your project                                                                          | What to use                                                                                                                                                       |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New setup or upgrading to the CLI, Session recording, HAR export, replay, or Mock     | **V2** on Node.js ≥18.18. Use the CLI or keep your existing `register()` integration.                                                                             |
| An existing V1 project that needs the original startup behavior and fixed-port bridge | Stay on **V1** with `node-network-devtools@1`. Use the [V1 README](https://github.com/GrinZero/node-network-devtools/tree/v1.0.30#readme) and upgrade when ready. |

## Quick start with V2

Install in the application directory and pass your application’s Node entry file
to `nnd dev`. This approach works without a `register()` call in your source.

```bash
npm install -D node-network-devtools@2
npx nnd dev src/app.js
```

Paste the `devtools://devtools/bundled/inspector.html?…` URL printed by the CLI
into Chrome’s address bar. In DevTools, select **Network** and trigger an
outbound request in your app. Select the request to inspect its headers,
payload, or response, depending on the active backend.

For a TypeScript entry point, install `tsx` and pass application arguments after `--`.

```bash
npm install -D tsx
npx nnd dev --runner tsx src/app.ts -- --port 3000
```

When the CLI starts Node’s Inspector, it waits for DevTools before running your
entry point. Add `--no-wait` to start immediately. Add `--open` to launch the
DevTools page automatically. On macOS, automatic opening uses Google Chrome.

## Choose a V2 backend

V2 selects one backend per process. `auto` is the default.

| Mode     | Use it when                                                                                                                                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto`   | Start here for ordinary HTTP/HTTPS and Fetch inspection. It prefers Native on Node 24.7+ when the Inspector provides the required capabilities and reports why it selects Legacy otherwise.                                              |
| `legacy` | Use it for V1-style capture, request bodies, WebSocket messages, SSE messages from Fetch, or Mock. It works from Node 18.18 and can opt in to `undici.fetch` interception.                                                               |
| `native` | Use it to inspect through Node’s experimental Network Inspector with the original networking APIs. Capture depends on the running Node version. The CLI sets the required flag and reports an error if a required capability is missing. |

```bash
npx nnd doctor --json
npx nnd dev --mode legacy src/app.js
```

Check `doctor` for the available capabilities and selection details. For HTTP/2,
use explicit Native mode on Node 22.20+ within the 22.x line. See the
[full capability table](packages/network-debugger/README.md#backend-capabilities).

## Keep your existing V1 integration

An existing `register()` call still opens DevTools automatically with your
regular app start command. The return value remains callable for cleanup.

```js
// At the start of the application entry, before outbound traffic.
const { register } = require('node-network-devtools')
const unregister = register()

// Call unregister() during application shutdown.
```

ES modules use `import { register } from 'node-network-devtools'`.
Use `devtools: { open: false }` to start without opening the browser.
For new code, await `unregister.ready` and use `target.devtoolsFrontendUrlCompat`
or `target.devtoolsFrontendUrl` to attach manually. Call
`await unregister.dispose()` during shutdown to wait for cleanup.

Top-level `intercept` and `serverPort` still select Legacy when no mode is
specified. `autoOpenDevtool` still maps to `devtools.open`. V2 assigns a free
target port by default and uses child-process IPC in place of the old bridge
port. See the [V1 to V2 migration guide](docs/v2-migration.md).

## Documentation

- [Package guide for configuration, Session, HAR, replay, and Mock](packages/network-debugger/README.md)
- [V2 architecture and test evidence](docs/v2-implementation-plan.md)
- [MIT license](LICENSE)

## From this tool to Node.js core

In June 2024, GrinZero [shared this tool with the Node.js Diagnostics Working Group](https://github.com/nodejs/diagnostics/issues/75#issuecomment-2148974505). It intercepted HTTP calls in the app and sent events to Chrome DevTools over CDP. Three weeks later, GrinZero [described request body capture and initiator tracking](https://github.com/nodejs/node/pull/53593#issuecomment-2191963009) on the first native implementation PR. [The author invited further feedback](https://github.com/nodejs/node/pull/53593#issuecomment-2194004312).

Node.js can capture this information inside the runtime. [GrinZero’s later patch](https://github.com/nodejs/node/commit/57ec13bc10) saves the call stack when a request is created and notifies DevTools once the presence of a body is known. That lets developers trace a request back to its origin even if the app writes its body later.
