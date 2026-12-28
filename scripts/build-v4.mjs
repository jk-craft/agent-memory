#!/usr/bin/env node
import { createRequire } from 'node:module'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const require = createRequire(import.meta.url)

function loadEsbuild() {
  for (const candidate of ['esbuild', path.join(rootDir, 'web', 'node_modules', 'esbuild')]) {
    try {
      return require(candidate)
    } catch {}
  }
  throw new Error('esbuild not found. Run `npm install` or `npm --prefix web install`.')
}

const esbuild = loadEsbuild()
const outDir = path.join(rootDir, 'scripts', 'v4')
fs.mkdirSync(outDir, { recursive: true })

const result = await esbuild.build({
  entryPoints: [path.join(rootDir, 'src', 'index.ts')],
  outfile: path.join(outDir, 'index.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  packages: 'external',
  minifySyntax: true,
  sourcemap: false,
  legalComments: 'none',
  banner: {
    js: '// Agent Memory v4.0 Core Engine (Compiled from strict TypeScript ESM via esbuild; 0 runtime dependencies)',
  },
})

if (result.errors?.length) {
  console.error(result.errors)
  process.exit(1)
}

const sizeKb = (fs.statSync(path.join(outDir, 'index.cjs')).size / 1024).toFixed(1)
console.log(`Built scripts/v4/index.cjs (${sizeKb} KB)`)
