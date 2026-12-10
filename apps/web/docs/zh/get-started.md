# 快速开始

Node Network Devtools 是一款软集成了 Chrome Devtools 的网络调试工具。它提供了相当于浏览器的网络调试体验，并且非常容易接入。

这里介绍 V2，要求 Node.js `>=18.18`。已有 V1 项目可查看
[V1 README](https://github.com/GrinZero/node-network-devtools/tree/v1.0.30#readme)
或 [V1 到 V2 迁移指南](https://github.com/GrinZero/node-network-devtools/blob/main/docs/v2-migration.md)。

## 安装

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

## 使用

把应用入口传给 CLI 即可接入。将终端输出的 `inspector.html` 调试地址粘贴到
Chrome 地址栏，切到 **Network（网络）**，然后在应用中触发一个出站请求。

```bash
npx nnd dev src/app.js
npm install -D tsx
npx nnd dev --runner tsx src/app.ts -- --port 3000
npx nnd doctor --json
```

CLI 启动 Node Inspector 时会等 DevTools 连接后再运行应用入口。加 `--no-wait`
可以立即运行，加 `--open` 可以自动打开 DevTools。

ESM 和 CommonJS 应用也可以使用库 API：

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

// 在应用退出流程中调用。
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

库调用默认打开 DevTools，在 macOS 上会指定 Google Chrome。需要只捕获时，
设为 `devtools.open: false`。完整配置见
[选项](./options.md) 和
[v1 到 v2 迁移指南](https://github.com/GrinZero/node-network-devtools/blob/main/docs/v2-migration.md)。
