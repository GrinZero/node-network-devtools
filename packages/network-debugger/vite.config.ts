/// <reference types="vitest" />
import { defineConfig } from 'vite'
import { resolve } from 'path'
import dts from 'vite-plugin-dts'

export default defineConfig(({ mode }) => ({
  build: {
    target: 'es2020',
    sourcemap: mode === 'development',
    outDir: 'dist',
    lib: {
      entry: {
        index: resolve(__dirname, 'src/index.ts'),
        fork: resolve(__dirname, 'src/fork/fork.ts'),
        cli: resolve(__dirname, 'src/cli/bin.ts'),
        config: resolve(__dirname, 'src/config/index.ts')
      }
    },
    rollupOptions: {
      external: [
        'http',
        'https',
        'child_process',
        'open',
        'ws',
        'iconv-lite',
        'zlib',
        'fs',
        'path',
        'url',
        'node:zlib',
        'node:fs',
        'node:fs/promises',
        'node:module',
        'node:os',
        'node:path',
        'node:child_process',
        'node:assert',
        'node:util',
        'node:events',
        'node:url',
        'node:net',
        'node:http',
        'node:https',
        'node:tls',
        'node:stream',
        'node:querystring',
        'node:crypto',
        'node:v8',
        'node:diagnostics_channel',
        'node:async_hooks',
        'node:buffer',
        'stream',
        'net',
        'undici',
        'node:inspector',
        'bufferutil'
      ],
      output: {
        globals: {
          http: 'http',
          https: 'https',
          child_process: 'cp',
          open: 'open',
          ws: 'ws',
          'iconv-lite': 'iconv',
          'node:zlib': 'zlib',
          fs: 'fs',
          path: 'path',
          url: 'url',
          'node:diagnostics_channel': 'diagnostics_channel',
          'node:async_hooks': 'async_hooks',
          'node:buffer': 'buffer',
          stream: 'stream',
          net: 'net',
          undici: 'undici',
          'node:util': 'node_util',
          'node:events': 'node_events',
          'node:url': 'node_url',
          'node:net': 'node_net',
          'node:http': 'node_http',
          'node:tls': 'node_tls',
          'node:stream': 'node_stream',
          'node:querystring': 'node_querystring',
          'node:crypto': 'node_crypto',
          'node:v8': 'node_v8',
          'node:inspector': 'node_inspector',
          bufferutil: 'bufferutil'
        }
      }
    }
  },
  plugins: [
    dts({
      tsconfigPath: resolve(__dirname, 'tsconfig.build.json')
    })
  ]
}))
