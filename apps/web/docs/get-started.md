# Get Started

Node Network Devtools is a network debugging tool that integrates Chrome Devtools. It provides a network debugging experience equivalent to a browser, and is ultra easy to access. It is free of proxy competition and trouble.

This guide covers V2, which requires Node.js `>=18.18`. For an existing V1
installation, see the [V1 README](https://github.com/GrinZero/node-network-devtools/tree/v1.0.30#readme)
or the [migration guide](https://github.com/GrinZero/node-network-devtools/blob/main/docs/v2-migration.md).

## Install

::: code-tabs

@tab pnpm

```bash:no-line-numbers
pnpm add -D node-network-devtools@2
```

@tab yarn

```bash:no-line-numbers
yarn add -D node-network-devtools@2
```

@tab npm

```bash:no-line-numbers
npm i -D node-network-devtools@2
```

:::

## Usage

Point the CLI at the application entry instead of adding a `register()` call.
Paste the printed `inspector.html` DevTools URL into Chrome’s address bar, then
open **Network** and trigger an outbound request in the application.

```bash
npx nnd dev src/app.js
npm install -D tsx
npx nnd dev --runner tsx src/app.ts -- --port 3000
npx nnd doctor --json
```

When the CLI starts Node Inspector, it waits for DevTools before running the
entry point. Add `--no-wait` to start immediately or `--open` to open DevTools
automatically.

Library registration is also available for ESM and CommonJS applications:

::: code-tabs

@tab typescript

```typescript
import { register } from 'node-network-devtools'

const registration = register({
  mode: 'auto',
  devtools: { open: true }
})

const ready = await registration.ready
console.log(ready.mode, ready.target.discoveryUrl)

// Call during application shutdown.
await registration.dispose()
```

@tab javascript

```javascript
const { register } = require('node-network-devtools')

const registration = register({
  mode: 'legacy',
  devtools: { open: true }
})

registration.ready.then(({ mode, target }) => {
  console.log(mode, target.discoveryUrl)
})
```

:::

Library registration opens DevTools by default and uses Google Chrome on macOS.
Set `devtools.open: false` to capture without opening a browser. See
[configuration options](./options.md) and the
[v1 to v2 migration guide](https://github.com/GrinZero/node-network-devtools/blob/main/docs/v2-migration.md).
