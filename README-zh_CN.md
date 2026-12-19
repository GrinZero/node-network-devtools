# Node Network Devtools

在 Chrome DevTools 的 **Network（网络）** 面板里查看 Node.js 应用发出的请求。

[English](README.md) | 简体中文

[![npm 下载量](https://img.shields.io/npm/dm/node-network-devtools?label=npm%20downloads)](https://www.npmjs.com/package/node-network-devtools)

运行 `npx nnd dev src/app.js` 即可查看请求，无需修改应用代码。V2 可在运行时支持的情况下使用 Node.js 原生检查器。要查看 WebSocket 帧、Fetch 的 SSE 消息或模拟响应，可加上 `--mode legacy`。[查看各版本支持的功能](packages/network-debugger/README.md#backend-capabilities)。

**从工具到上游**　维护者 GrinZero 在 Node.js 首个原生网络检查 PR 中分享了这个工具的设计，后来亲自把其中的请求体查看能力带进了 Node.js 核心。[Node 26.1.0](https://github.com/nodejs/node/blob/e3f4eb22b868d343fac2114f60da3f41755fbe21/doc/changelogs/CHANGELOG_V26.md#L3408) 修复了绝对 URL 显示错误，[Node 27 Alpha](https://github.com/nodejs/node/blob/e3f4eb22b868d343fac2114f60da3f41755fbe21/doc/changelogs/CHANGELOG_V27.md#L125) 增加了内置 HTTP 客户端的文本请求体查看能力。[查看真实 DevTools 测试记录](docs/test-evidence/v2/devtools-fixes/README.md)。 [查看原生实现的设计讨论与版本记录](#从独立工具到-nodejs-原生检查器)

## 选 V1 还是 V2

| 你的项目                                                      | 适用版本                                                                                                                                  |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 新接入，或想升级使用 CLI、会话录制、HAR 导出、请求回放或 Mock | 用 **V2**，要求 Node.js ≥18.18。可以从 CLI 启动，也可以沿用项目里的 `register()`。                                                        |
| 已用 V1，暂时依赖原来的启动行为和固定端口桥接                 | 用 `node-network-devtools@1` 继续留在 **V1**，用法见 [V1 README](https://github.com/GrinZero/node-network-devtools/tree/v1.0.30#readme)。 |

## V2 快速开始

在应用目录里安装 V2，把 Node.js 入口文件传给 `nnd dev`。这条接入路径无需在业务
源码里调用 `register()`。

```bash
npm install -D node-network-devtools@2
npx nnd dev src/app.js
```

把终端输出的 `devtools://devtools/bundled/inspector.html?…` 地址粘贴到 Chrome
地址栏。在 DevTools 里切到 **Network（网络）**，然后在应用里触发一个出站请求。
点击请求查看 Headers、Payload 或 Response，具体内容取决于当前后端的能力。

如果入口是 TypeScript，先装 `tsx`。应用自己的参数放在 `--` 后面。

```bash
npm install -D tsx
npx nnd dev --runner tsx src/app.ts -- --port 3000
```

CLI 启动 Node Inspector 时，默认等待 DevTools 连接后再执行应用入口。加
`--no-wait` 可以立即启动，加 `--open` 可以自动打开调试页面。macOS 上会指定
Google Chrome 打开。

## V2 后端怎么选

V2 每个进程使用一个后端，默认是 `auto`。

| 模式     | 适用场景                                                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto`   | 普通 HTTP/HTTPS 和 Fetch 请求从这里开始。Node 24.7+ 上，如果 Inspector 满足所需能力，就优先用 Native。改用 Legacy 时会报告原因。                |
| `legacy` | 想沿用 V1 的捕获方式，或要看请求体、WebSocket 消息、Fetch 的 SSE 消息，或使用 Mock。支持 Node 18.18 起的运行环境，也可按需拦截 `undici.fetch`。 |
| `native` | 希望保留原有网络 API，通过 Node 实验性的 Network Inspector 捕获。实际能力取决于 Node 版本。CLI 会加上所需启动参数，能力不足时会报错。           |

```bash
npx nnd doctor --json
npx nnd dev --mode legacy src/app.js
```

用 `doctor` 查看当前运行时的能力和选择结果。需要 HTTP/2 时，用 22.x 中的
Node 22.20 或更新版本，显式选择 Native。详见
[完整能力表](packages/network-debugger/README.md#backend-capabilities)。

## 沿用 V1 的接入方式

应用照原来的命令启动，`register()` 仍会自动打开 DevTools，返回的
`unregister()` 仍可用于清理。

```js
// 放在应用入口，确保在发出请求前注册。
const { register } = require('node-network-devtools')
const unregister = register()

// 在应用退出流程里调用 unregister()。
```

ESM 可以用 `import { register } from 'node-network-devtools'`。希望只开始捕获时，
传入 `devtools: { open: false }`。新代码可以等待
`unregister.ready` 获取 `target.devtoolsFrontendUrlCompat` 或
`target.devtoolsFrontendUrl`，退出时用 `await unregister.dispose()` 等待清理完成。

如果没有指定模式，旧的顶层 `intercept` 和 `serverPort` 仍会选择 Legacy。
`autoOpenDevtool` 仍映射到 `devtools.open`。V2 默认分配空闲调试端口，应用侧桥接
改用子进程 IPC。选项迁移见 [V1 到 V2 迁移指南](docs/v2-migration.md)。

## 文档

- [npm 包指南，含配置、Session、HAR、回放与 Mock](packages/network-debugger/README.md)
- [V2 架构与验收证据](docs/v2-implementation-plan.md)
- [MIT 许可证](LICENSE)

## 从独立工具到 Node.js 原生检查器

2024 年 6 月，GrinZero [向 Node.js 诊断工作组展示了这个工具](https://github.com/nodejs/diagnostics/issues/75#issuecomment-2148974505)。早期版本在应用层拦截 HTTP 请求，通过 Chrome DevTools 协议把它们送到 Network 面板。三周后，Node.js 首个原生实现 PR 开始讨论，GrinZero [分享了请求体采集和调用来源追踪的设计](https://github.com/nodejs/node/pull/53593#issuecomment-2191963009)，并[受邀继续提供反馈](https://github.com/nodejs/node/pull/53593#issuecomment-2194004312)。

原生检查器可以直接在运行时获取数据。GrinZero [后来提交的改动](https://github.com/nodejs/node/commit/57ec13bc10)把两个时点分开处理。创建请求时保存调用栈，等到确定有没有请求体时再通知 DevTools。即使应用稍后才写入数据，开发者仍能看到发起请求的代码位置。
