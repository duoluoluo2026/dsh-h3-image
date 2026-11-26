#!/usr/bin/env node
/**
 * 仓库自检：不联网、不需要依赖，CI 和本地都用这一个入口。
 *
 *   node scripts/check.mjs
 *
 * 检查项：
 *  1. package.json / locale/*.json 能被解析，关键字段齐全；
 *  2. lib/index.js、lib/client.js 语法正确（node --check）；
 *  3. 包里该有的文件都在（图标、品牌图、README、LICENSE、patch）；
 *  4. 面板确实引用品牌图，而不是还留着旧的 “H3” 占位方块；
 *  5. 没有把 API Key 之类的密钥写进源码。
 */
import { readFile, access } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const passes = []

const fail = (message) => failures.push(message)
const pass = (message) => passes.push(message)

async function exists(relative) {
  try {
    await access(join(root, relative))
    return true
  } catch {
    return false
  }
}

async function readJson(relative) {
  try {
    return JSON.parse(await readFile(join(root, relative), 'utf8'))
  } catch (error) {
    fail(`${relative} 读不出来或不是合法 JSON：${error.message}`)
    return null
  }
}

const pkg = await readJson('package.json')
if (pkg) {
  for (const key of ['name', 'version', 'description', 'license', 'type', 'main', 'exports']) {
    if (!pkg[key]) fail(`package.json 缺少字段 ${key}`)
  }
  if (pkg.type !== 'module') fail('package.json 的 type 必须是 module')
  if (pkg.main !== './lib/index.js') fail('package.json 的 main 必须指向 ./lib/index.js')
  if (!/^\d+\.\d+\.\d+$/.test(String(pkg.version || ''))) fail(`版本号不是 x.y.z：${pkg.version}`)
  if (!(pkg.files || []).includes('assets')) fail('package.json 的 files 要包含 assets（品牌图标靠它进包）')
  pass(`package.json：${pkg.name}@${pkg.version}（${pkg.license}）`)
}

for (const locale of ['locale/en.json', 'locale/zh.json']) {
  const value = await readJson(locale)
  if (value) pass(`${locale} 可解析`)
}

for (const file of [
  'lib/index.js',
  'lib/client.js',
  'README.md',
  'LICENSE',
  'CHANGELOG.md',
  'icon.svg',
  'cordis.patch.yml',
  'assets/minimax-mark.png',
  'design/panel.html',
  'design/tokens.css',
  'docs/panel-light.jpg',
  'docs/panel-dark.jpg',
]) {
  if (await exists(file)) pass(`${file} 存在`)
  else fail(`缺少文件：${file}`)
}

// 用 stdio: 'inherit' 而不是管道：有的环境（例如 DSH 的沙箱）禁止子进程走命名管道，
// 管道模式下 spawn 会直接 EPERM，看起来像“语法错误”其实什么都没跑。
for (const file of ['lib/index.js', 'lib/client.js', 'scripts/check.mjs']) {
  if (!(await exists(file))) continue
  const result = spawnSync(process.execPath, ['--check', join(root, file)], { stdio: 'inherit' })
  if (result.status === 0) pass(`${file} 语法正确`)
  else if (result.error) fail(`${file} 跑不了 node --check：${result.error.code}`)
  else fail(`${file} 语法错误（往上翻 node 的输出）`)
}

const client = (await exists('lib/client.js')) ? await readFile(join(root, 'lib/client.js'), 'utf8') : ''
if (client) {
  if (!client.includes('/dsh-h3-image/brand.png')) fail('面板没有引用 /dsh-h3-image/brand.png')
  else pass('面板引用了品牌图')
  if (/h3-thumb-rule/.test(client)) fail('旧的 H3 占位方块样式还留在 client.js 里')
}

const host = (await exists('lib/index.js')) ? await readFile(join(root, 'lib/index.js'), 'utf8') : ''
if (host && !/brand\.png/.test(host)) fail('服务端没有提供 brand.png 路由')

for (const file of ['lib/index.js', 'lib/client.js', 'cordis.patch.yml', 'package.json']) {
  if (!(await exists(file))) continue
  const text = await readFile(join(root, file), 'utf8')
  const leak = text.match(/MINIMAX_API_KEY\s*[:=]\s*['"][^'"\s]{8,}['"]|apiKey\s*:\s*['"][^'"\s]{8,}['"]/)
  if (leak) fail(`${file} 里像是写死了密钥：${leak[0].slice(0, 40)}…`)
  else pass(`${file} 没有硬编码密钥`)
}

if (await exists('cordis.patch.yml')) {
  const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
  if (!/apiKey:\s*''/.test(patch)) fail("cordis.patch.yml 的 apiKey 应该是空字符串 ''，密钥走插件设置或环境变量")
  else pass('cordis.patch.yml 的 apiKey 留空')
}

const icon = (await exists('icon.svg')) ? await readFile(join(root, 'icon.svg'), 'utf8') : ''
if (icon && !icon.includes('data:image/png;base64,')) fail('icon.svg 里没有内嵌品牌图')

for (const message of passes) console.log(`  ✓ ${message}`)
if (failures.length > 0) {
  console.error(`\n✗ 自检失败，共 ${failures.length} 项：`)
  for (const message of failures) console.error(`  - ${message}`)
  process.exit(1)
}
console.log(`\n✓ 全部通过（${passes.length} 项检查）`)
