/**
 * MiniMax H3-Image generation for DeepSeek Harness.
 *
 * Host half: one agent tool (`generate_image`) and one small HTTP API used by the
 * Client panel under /dsh-minimax-image/. Both call `generate()` below, so the
 * tool and the UI behave identically.
 */
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { mkdir, readFile, writeFile, readdir, stat, copyFile, unlink, rename, rmdir } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'

const ROUTE = '/dsh-h3-image'
const API = ROUTE + '/api/'
const FILE = ROUTE + '/file/'
/** 面板 POST 会带的自定义头；跨站 no-cors / 表单请求带不了它，配合同源校验挡 CSRF。 */
const CLIENT_HEADER = 'x-dsh-h3-image-client'
/** 面板左上角的品牌图标（包内 assets/minimax-mark.png），由下面的静态路由喂给侧栏。 */
const BRAND = ROUTE + '/brand.png'
const BRAND_FILE = new URL('../assets/minimax-mark.png', import.meta.url)
const INDEX = 'index.json'
const ALBUMS = 'albums.json'
const INDEX_LIMIT = 240
const ALBUM_LIMIT = 60

const MODELS = ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed']
const AREAS = ['1K', '2K', '4K']
const RATIOS = ['auto', '1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9', '3:1', '1:3']

// 参考图：H3-Image 的改图接口 /v1/images/edits 收 1–16 张，
// 每张可以是 http(s) 地址、mm_file://{file_id}，或 data:image/<fmt>;base64,<data>。
// 这里只接受 data URL（面板和工具都把本地图片转成 data URL 再发）。
const REFERENCES_MAX = 16
const REFERENCE_BYTES = 8 * 1024 * 1024
const BODY_LIMIT = 48 * 1024 * 1024
const DATA_URL = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/i

// Hard dependencies: apply() must not run before these services exist. Resolving
// them lazily with ctx.get() silently skipped every registration whenever the row
// activated ahead of the service during a cold boot.
export const inject = ['tools', 'webServer']

class UserError extends Error {
  constructor(message, status = 400, code = 'bad_request', hint = '') {
    super(message)
    this.name = 'UserError'
    this.status = status
    this.code = code
    this.hint = hint
  }
}

function normalizeConfig(raw) {
  const config = raw && typeof raw === 'object' ? raw : {}
  const port = process.env.MINIMAX_BASE_URL
  return {
    apiKey: typeof config.apiKey === 'string' ? config.apiKey.trim() : '',
    baseUrl: String(config.baseUrl || port || 'https://api.minimaxi.com').replace(/\/+$/, ''),
    model: String(config.model || 'MiniMax-H3-Image'),
    defaultArea: AREAS.includes(config.defaultArea) ? config.defaultArea : '2K',
    outputDir: String(config.outputDir || join(homedir(), 'Pictures', 'DSH-Images')),
    timeoutMs: Number.isFinite(config.timeoutMs) && config.timeoutMs > 1000 ? config.timeoutMs : 600000,
    maxImages: Number.isInteger(config.maxImages) && config.maxImages > 0 ? Math.min(config.maxImages, 10) : 4,
  }
}

function clampInt(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function sniffImage(buffer) {
  if (buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' }
  }
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' }
  }
  if (buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' }
  }
  return null
}

function parseSize(value) {
  const match = /^(\d{3,5})x(\d{3,5})$/.exec(String(value || '').trim())
  if (!match) return null
  return { width: Number(match[1]), height: Number(match[2]) }
}

/** 把一张参考图（data URL）校验并规范成接口要的格式。 */
function normalizeReference(value, position) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return null
  const match = DATA_URL.exec(text)
  if (!match) {
    throw new UserError(
      `第 ${position + 1} 张参考图格式不对：需要 png / jpg / webp 的 data URL，例如 data:image/jpeg;base64,...`,
      400,
      'bad_reference',
    )
  }
  const ext = match[1].toLowerCase()
  const mime = ext === 'jpg' ? 'jpeg' : ext
  const base64 = match[2].replace(/\s+/g, '')
  const bytes = Math.floor((base64.length * 3) / 4)
  if (bytes < 1024) throw new UserError(`第 ${position + 1} 张参考图是空的。`, 400, 'bad_reference')
  if (bytes > REFERENCE_BYTES) {
    throw new UserError(
      `第 ${position + 1} 张参考图太大：${Math.round(bytes / 1024 / 1024)} MB，单张上限 8 MB。`,
      413,
      'reference_too_large',
      '面板里会自动缩到 2048px 再发；走工具时先把图片压小一点。',
    )
  }
  return { url: `data:image/${mime};base64,${base64}`, mime, bytes }
}

function normalizeReferences(input) {
  const list = Array.isArray(input) ? input : input ? [input] : []
  if (list.length > REFERENCES_MAX) {
    throw new UserError(`参考图最多 ${REFERENCES_MAX} 张。`, 400, 'too_many_references')
  }
  return list.map((item, index) => normalizeReference(item, index)).filter(Boolean)
}

function stamp() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

function sendJson(res, status, value) {  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolvePromise, rejectPromise) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        rejectPromise(new UserError('请求体太大。', 413, 'payload_too_large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text.trim()) return resolvePromise({})
      try {
        resolvePromise(JSON.parse(text))
      } catch {
        rejectPromise(new UserError('请求体不是合法 JSON。', 400, 'bad_json'))
      }
    })
    req.on('error', rejectPromise)
  })
}

function mapProviderError(status, json, raw) {
  const error = (json && json.error) || {}
  const code = String(error.code || error.type || (json && json.base_resp && json.base_resp.status_code) || status)
  const message = String(
    error.message ||
      (json && json.base_resp && json.base_resp.status_msg) ||
      (json && json.message) ||
      (raw ? raw.slice(0, 300) : '') ||
      `HTTP ${status}`,
  )
  const text = `${code} ${message}`
  let hint = ''
  if (/insufficient|balance|1008/i.test(text)) {
    hint = 'MiniMax 账户余额不足：请到 platform.minimaxi.com 充值，或换一个有额度的 API Key。'
  } else if (/invalid api key|unauthor|2049|1004/i.test(text)) {
    hint =
      'API Key 无效：检查插件配置里的 apiKey。中国大陆站（api.minimaxi.com）与国际站（api.minimax.io）的 Key 不通用。'
  } else if (/sensitive|safety|1026|1027/i.test(text)) {
    hint = '提示词或被生成的内容被内容安全策略拦截，改写提示词后再试。'
  } else if (/rate limit|too many|1002|429/i.test(text)) {
    hint = '触发频率限制，请稍等片刻再试。'
  }
  return { status: status >= 400 ? status : 502, code, message, hint }
}

/** 在系统的文件管理器里打开一个目录（只用于插件的输出目录）。 */
function openInFileManager(dir) {
  return new Promise((resolvePromise, rejectPromise) => {
    const platform = process.platform
    const command = platform === 'win32' ? 'explorer.exe' : platform === 'darwin' ? 'open' : 'xdg-open'
    let child
    try {
      child = spawn(command, [dir], { detached: true, stdio: 'ignore' })
    } catch (error) {
      rejectPromise(error)
      return
    }
    child.on('error', rejectPromise)
    child.on('spawn', () => {
      // explorer.exe 打开成功后也会返回 1，所以只等 spawn，不关心退出码。
      try {
        child.unref()
      } catch {}
      resolvePromise()
    })
  })
}

/** 图集名 → 文件夹名：去掉 Windows 非法字符、首尾的点空格，避开保留设备名。 */
function albumFolder(name) {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 40)
  const base = cleaned || '图集'
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base) ? `_${base}` : base
}

/** 同源判断：浏览器跨站请求一定带 Origin，非浏览器客户端（curl 等）不带、没有 CSRF 攻击面。 */
function sameOrigin(req) {
  const origin = String(req.headers.origin || '')
  if (!origin) return true
  try {
    const host = String(req.headers.host || '')
    return Boolean(host) && new URL(origin).host === host
  } catch {
    return false
  }
}

export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)
  const dir = resolve(config.outputDir)
  let writeChain = Promise.resolve()
  let dirReady = false

  const apiKey = () => config.apiKey || (process.env.MINIMAX_API_KEY || '').trim()

  async function ensureDir() {
    if (dirReady) return
    await mkdir(dir, { recursive: true })
    dirReady = true
  }

  async function readIndex() {
    try {
      const text = await readFile(join(dir, INDEX), 'utf8')
      const list = JSON.parse(text)
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }

  function serialized(task) {
    const next = writeChain.then(task, task)
    writeChain = next.catch(() => {})
    return next
  }

  function remember(entries) {
    return serialized(async () => {
      const list = await readIndex()
      const fresh = entries.filter((entry) => !list.some((item) => item.id === entry.id))
      await writeFile(join(dir, INDEX), JSON.stringify([...fresh, ...list].slice(0, INDEX_LIMIT), null, 1), 'utf8')
    })
  }

  async function download(url) {
    let response
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(180000) })
    } catch (error) {
      throw new UserError(`下载生成结果失败：${error && error.message ? error.message : error}`, 502, 'download_failed')
    }
    if (!response.ok) {
      throw new UserError(`下载生成结果失败（HTTP ${response.status}）。`, 502, 'download_failed')
    }
    return Buffer.from(await response.arrayBuffer())
  }

  async function generate(input) {
    const prompt = String((input && input.prompt) || '').trim()
    if (!prompt) throw new UserError('请先写一句提示词。', 400, 'empty_prompt')
    if (prompt.length > 32000) throw new UserError('提示词太长：上限 32000 字符。', 400, 'prompt_too_long')

    // 带参考图就走改图接口，否则走纯文生图；两条路返回结构一致。
    const references = normalizeReferences(input && input.images)
    const editing = references.length > 0

    const key = apiKey()
    if (!key) {
      throw new UserError(
        '还没有配置 MiniMax API Key。',
        401,
        'missing_key',
        '在插件配置里填写 apiKey（插件页 → MiniMax 生图 → 配置），或在环境变量里设置 MINIMAX_API_KEY。',
      )
    }

    const model = MODELS.includes(input && input.model) ? input.model : config.model
    if (!MODELS.includes(model)) throw new UserError(`不支持的模型：${model}`, 400, 'bad_model')
    const n = clampInt(input && input.n, 1, config.maxImages, 1)
    const payload = { model, prompt, n, response_format: 'url' }
    if (editing) {
      payload.images = references.map((item) => ({ image_url: item.url }))
      payload.size = 'auto'
    }

    const size = input && input.size ? parseSize(input.size) : null
    if (input && input.size && !size) {
      throw new UserError('size 需要写成 宽x高，例如 2048x2048。', 400, 'bad_size')
    }
    let usedRatio = ''
    let usedArea = ''
    if (size) {
      payload.size = `${size.width}x${size.height}`
    } else {
      const ratio = RATIOS.includes(input && input.aspect_ratio) ? input.aspect_ratio : 'auto'
      if (ratio !== 'auto') payload.aspect_ratio = ratio
      payload.area = AREAS.includes(input && input.area) ? input.area : config.defaultArea
      usedRatio = ratio
      usedArea = payload.area
    }
    // 改图接口总是走提示词增强，没有 disable_prompt_enhanced 这个开关。
    if (!editing && input && input.disable_prompt_enhanced === true) {
      if (!payload.size && !payload.aspect_ratio) {
        throw new UserError('关闭提示词增强时需要指定 size 或明确的画面比例。', 400, 'enhance_requires_size')
      }
      payload.disable_prompt_enhanced = true
    }

    const endpoint = editing ? '/v1/images/edits' : '/v1/images/generations'
    let response
    try {
      response = await fetch(`${config.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(config.timeoutMs),
      })
    } catch (error) {
      const reason = error && error.message ? error.message : String(error)
      throw new UserError(
        `连接 MiniMax 失败：${reason}`,
        502,
        'network_error',
        `当前线路是 ${config.baseUrl}。国内站请用 https://api.minimaxi.com，国际站用 https://api.minimax.io。`,
      )
    }

    const raw = await response.text()
    let json = null
    try {
      json = raw ? JSON.parse(raw) : null
    } catch {
      json = null
    }
    if (!response.ok || !json) {
      const mapped = mapProviderError(response.status, json, raw)
      throw new UserError(mapped.message, mapped.status, mapped.code, mapped.hint)
    }

    const items = Array.isArray(json.data) ? json.data : []
    if (items.length === 0) {
      throw new UserError('接口没有返回图片。', 502, 'empty_response')
    }

    await ensureDir()
    const images = []
    const failures = []
    const entries = []
    let index = 0
    for (const item of items) {
      if (item && item.error) {
        failures.push({ code: String(item.error.code || ''), message: String(item.error.message || '生成失败') })
        continue
      }
      if (!item || !item.url) {
        failures.push({ code: 'no_url', message: '接口没有返回图片地址' })
        continue
      }
      let buffer
      try {
        buffer = await download(item.url)
      } catch (error) {
        failures.push({ code: error.code || 'download_failed', message: error.message })
        continue
      }
      const kind = sniffImage(buffer)
      if (!kind) {
        failures.push({ code: 'bad_image', message: '下载到的内容不是图片' })
        continue
      }
      const id = `${stamp()}-${randomBytes(3).toString('hex')}${index ? `-${index}` : ''}.${kind.ext}`
      const file = join(dir, id)
      await writeFile(file, buffer)
      const dims = parseSize(item.size) || size || { width: null, height: null }
      const entry = {
        id,
        path: file,
        width: dims.width,
        height: dims.height,
        size: item.size || '',
        bytes: buffer.length,
        prompt,
        revised_prompt: item.revised_prompt || '',
        model,
        mode: editing ? 'edit' : 'text',
        references: references.length,
        aspect_ratio: usedRatio,
        area: usedArea,
        n,
        createdAt: new Date().toISOString(),
      }
      entries.push(entry)
      images.push(entry)
      index += 1
    }

    if (entries.length > 0) {
      try {
        await remember(entries)
      } catch {
        /* the index is a convenience; a write failure must not lose the images */
      }
    }
    if (images.length === 0) {
      const first = failures[0]
      throw new UserError(
        first ? first.message : '所有图片都生成失败。',
        502,
        (first && first.code) || 'failed',
        '可以改写提示词后再试；如果持续失败，检查账户额度与内容安全策略。',
      )
    }

    return {
      ok: true,
      model,
      prompt,
      mode: editing ? 'edit' : 'text',
      references: references.length,
      aspect_ratio: usedRatio,
      area: usedArea,
      images: images.map(({ id, path, width, height, size, revised_prompt }) => ({
        id,
        path,
        width,
        height,
        size,
        url: FILE + encodeURIComponent(id),
        revised_prompt,
      })),
      failures,
      usage: json.usage || null,
      outputDir: dir,
    }
  }

  async function history(limit) {
    const list = await readIndex()
    return list.slice(0, clampInt(limit, 1, 60, 18)).map((entry) => ({
      id: entry.id,
      width: entry.width,
      height: entry.height,
      prompt: entry.prompt,
      model: entry.model,
      mode: entry.mode || 'text',
      favorite: Boolean(entry.favorite),
      albums: Array.isArray(entry.albums) ? entry.albums : [],
      aspect_ratio: entry.aspect_ratio || '',
      area: entry.area || '',
      n: entry.n || 1,
      createdAt: entry.createdAt,
      url: FILE + encodeURIComponent(entry.id),
    }))
  }

  /* ------------------------------------------------------- favorites / albums */

  async function readAlbums() {
    try {
      const text = await readFile(join(dir, ALBUMS), 'utf8')
      const list = JSON.parse(text)
      if (!Array.isArray(list)) return []
      const used = new Set()
      return list
        .filter((item) => item && item.id && item.name)
        .map((item) => {
          // 老记录没有 folder（文件夹名）时按图集名推一个，重名时加 -2、-3。
          const base = typeof item.folder === 'string' && item.folder ? item.folder : albumFolder(item.name)
          let folder = base
          let n = 2
          while (used.has(folder.toLowerCase())) folder = `${base}-${n++}`
          used.add(folder.toLowerCase())
          return { ...item, folder }
        })
    } catch {
      return []
    }
  }

  function writeAlbums(list) {
    return serialized(async () => {
      await ensureDir()
      await writeFile(join(dir, ALBUMS), JSON.stringify(list, null, 1), 'utf8')
    })
  }

  /** 读改写 index.json：mutator 返回新数组。 */
  function mutateIndex(mutator) {
    return serialized(async () => {
      const list = await readIndex()
      const next = mutator(list) || list
      await ensureDir()
      await writeFile(join(dir, INDEX), JSON.stringify(next.slice(0, INDEX_LIMIT), null, 1), 'utf8')
      return next
    })
  }

  async function setFavorite(id, favorite) {
    let found = null
    await mutateIndex((list) =>
      list.map((entry) => {
        if (entry.id !== id) return entry
        found = { ...entry, favorite: Boolean(favorite) }
        return found
      }),
    )
    if (!found) throw new UserError('没有找到这张图。', 404, 'not_found')
    return { id: found.id, favorite: Boolean(found.favorite) }
  }

  async function albumList() {
    const albums = await readAlbums()
    const list = await readIndex()
    const counts = new Map()
    for (const entry of list) {
      for (const id of Array.isArray(entry.albums) ? entry.albums : []) {
        counts.set(id, (counts.get(id) || 0) + 1)
      }
    }
    return albums.map((album) => ({ ...album, count: counts.get(album.id) || 0 }))
  }

  async function createAlbum(name) {
    const clean = String(name || '').trim().slice(0, 24)
    if (!clean) throw new UserError('图集名不能为空。', 400, 'empty_album')
    const albums = await readAlbums()
    if (albums.length >= ALBUM_LIMIT) throw new UserError(`图集最多 ${ALBUM_LIMIT} 个。`, 400, 'too_many_albums')
    if (albums.some((item) => item.name === clean)) throw new UserError('已经有同名图集了。', 400, 'duplicate_album')
    const base = albumFolder(clean)
    let folder = base
    let n = 2
    while (albums.some((item) => item.folder.toLowerCase() === folder.toLowerCase())) folder = `${base}-${n++}`
    const album = {
      id: 'a' + Date.now().toString(36) + randomBytes(2).toString('hex'),
      name: clean,
      folder,
      createdAt: new Date().toISOString(),
    }
    await ensureDir()
    await mkdir(join(dir, folder), { recursive: true })
    await writeAlbums([...albums, album])
    return { ...album, count: 0 }
  }

  /**
   * 把某个图集的成员一次性设成 ids（编辑器里勾完一次保存）。
   * 图集就是一个真实文件夹：勾上的图复制进去，取消勾选的把副本删掉（原图不动）。
   */
  async function setAlbumImages(albumId, ids) {
    const albums = await readAlbums()
    const album = albums.find((item) => item.id === albumId)
    if (!album) throw new UserError('没有这个图集。', 404, 'album_not_found')
    const list = await readIndex()
    const known = new Set(list.map((entry) => entry.id))
    const after = new Set(ids.map((id) => String(id)).filter((id) => known.has(id)))
    const before = new Set(
      list.filter((entry) => (Array.isArray(entry.albums) ? entry.albums : []).includes(albumId)).map((entry) => entry.id),
    )
    await ensureDir()
    const albumDir = join(dir, album.folder)
    await mkdir(albumDir, { recursive: true })
    for (const id of after) {
      if (before.has(id)) continue
      try {
        await copyFile(join(dir, id), join(albumDir, id))
      } catch {
        /* 原图不在了就跳过，索引里仍然记成员 */
      }
    }
    for (const id of before) {
      if (after.has(id)) continue
      try {
        await unlink(join(albumDir, id))
      } catch {
        /* 副本本来就不在 */
      }
    }
    await mutateIndex((entries) =>
      entries.map((entry) => {
        const members = new Set(Array.isArray(entry.albums) ? entry.albums : [])
        if (after.has(entry.id)) members.add(albumId)
        else members.delete(albumId)
        return { ...entry, albums: [...members] }
      }),
    )
    return true
  }

  /** 改名：图集记录 + 磁盘文件夹一起改，里面的副本跟着走。 */
  async function renameAlbum(albumId, name) {
    const albums = await readAlbums()
    const album = albums.find((item) => item.id === albumId)
    if (!album) throw new UserError('没有这个图集。', 404, 'album_not_found')
    const clean = String(name || '').trim().slice(0, 24)
    if (!clean) throw new UserError('图集名不能为空。', 400, 'empty_album')
    if (albums.some((item) => item.id !== albumId && item.name === clean)) {
      throw new UserError('已经有同名图集了。', 400, 'duplicate_album')
    }
    if (clean === album.name) return { ...album, count: (await albumList()).find((item) => item.id === albumId)?.count || 0 }
    const base = albumFolder(clean)
    let folder = base
    let n = 2
    while (albums.some((item) => item.id !== albumId && item.folder.toLowerCase() === folder.toLowerCase())) {
      folder = `${base}-${n++}`
    }
    if (folder !== album.folder) {
      await ensureDir()
      try {
        await rename(join(dir, album.folder), join(dir, folder))
      } catch {
        await mkdir(join(dir, folder), { recursive: true })
      }
    }
    const next = albums.map((item) => (item.id === albumId ? { ...item, name: clean, folder } : item))
    await writeAlbums(next)
    const fresh = (await albumList()).find((item) => item.id === albumId)
    return fresh || { ...next.find((item) => item.id === albumId), count: 0 }
  }

  /** 删图集：删记录、从每张图上摘掉这个图集，并清掉文件夹里的副本（有别的文件就留下文件夹）。 */
  async function deleteAlbum(albumId) {
    const albums = await readAlbums()
    const album = albums.find((item) => item.id === albumId)
    if (!album) throw new UserError('没有这个图集。', 404, 'album_not_found')
    const list = await readIndex()
    const albumDir = join(dir, album.folder)
    for (const entry of list) {
      if (!(Array.isArray(entry.albums) ? entry.albums : []).includes(albumId)) continue
      try {
        await unlink(join(albumDir, entry.id))
      } catch {
        /* 副本不在了就算 */
      }
    }
    try {
      await rmdir(albumDir)
    } catch {
      /* 里面还有别的文件，保留文件夹 */
    }
    await writeAlbums(albums.filter((item) => item.id !== albumId))
    await mutateIndex((entries) =>
      entries.map((entry) => {
        const members = new Set(Array.isArray(entry.albums) ? entry.albums : [])
        members.delete(albumId)
        return { ...entry, albums: [...members] }
      }),
    )
    return true
  }

  /** 批量删图：一次删多张，逻辑同单张（原图 + 各图集副本 + 索引）。 */
  async function deleteImages(ids) {
    const wanted = new Set(ids.map((id) => String(id)))
    const list = await readIndex()
    const albums = await readAlbums()
    const removed = []
    for (const entry of list) {
      if (!wanted.has(entry.id)) continue
      for (const albumId of Array.isArray(entry.albums) ? entry.albums : []) {
        const album = albums.find((item) => item.id === albumId)
        if (!album) continue
        try {
          await unlink(join(dir, album.folder, entry.id))
        } catch {}
      }
      try {
        await unlink(join(dir, entry.id))
      } catch {}
      removed.push(entry.id)
    }
    if (removed.length === 0) throw new UserError('没有找到这些图。', 404, 'not_found')
    await mutateIndex((entries) => entries.filter((item) => !wanted.has(item.id)))
    return { ids: removed }
  }

  /** 删掉一张图：原图 + 各图集文件夹里的副本 + 索引记录。 */
  async function deleteImage(id) {
    const list = await readIndex()
    const entry = list.find((item) => item.id === id)
    if (!entry) throw new UserError('没有找到这张图。', 404, 'not_found')
    const albums = await readAlbums()
    for (const albumId of Array.isArray(entry.albums) ? entry.albums : []) {
      const album = albums.find((item) => item.id === albumId)
      if (!album) continue
      try {
        await unlink(join(dir, album.folder, id))
      } catch {}
    }
    try {
      await unlink(join(dir, id))
    } catch {}
    await mutateIndex((entries) => entries.filter((item) => item.id !== id))
    return { id }
  }

  /**
   * 把一张图「移动」到某个图集：从原来的图集里摘掉（连文件夹里的副本一起删），
   * 只留在目标图集里，并把副本复制进目标文件夹。
   */
  async function assignAlbumImage(imageId, albumId) {
    const albums = await readAlbums()
    const target = albums.find((item) => item.id === albumId)
    if (!target) throw new UserError('没有这个图集。', 404, 'album_not_found')
    const list = await readIndex()
    const entry = list.find((item) => item.id === imageId)
    if (!entry) throw new UserError('没有找到这张图。', 404, 'not_found')
    const before = Array.isArray(entry.albums) ? entry.albums : []
    await ensureDir()
    const targetDir = join(dir, target.folder)
    await mkdir(targetDir, { recursive: true })
    if (!before.includes(albumId)) {
      try {
        await copyFile(join(dir, imageId), join(targetDir, imageId))
      } catch {
        /* 原图不在了就只记索引 */
      }
    }
    for (const id of before) {
      if (id === albumId) continue
      const other = albums.find((item) => item.id === id)
      if (!other) continue
      try {
        await unlink(join(dir, other.folder, imageId))
      } catch {}
    }
    await mutateIndex((entries) =>
      entries.map((item) => (item.id === imageId ? { ...item, albums: [albumId] } : item)),
    )
    return { id: imageId, albums: [albumId] }
  }

  /** 工具这条路上，参考图是本地文件；读成 data URL 再交给 generate()。 */
  async function withLocalImages(input) {
    const list = Array.isArray(input && input.image_paths) ? input.image_paths : input && input.image_path ? [input.image_path] : []
    const paths = list.map((item) => String(item || '').trim()).filter(Boolean)
    if (paths.length === 0) return input
    if (paths.length > REFERENCES_MAX) {
      throw new UserError(`参考图最多 ${REFERENCES_MAX} 张。`, 400, 'too_many_references')
    }
    const images = []
    for (const path of paths) {
      const file = resolve(path)
      let buffer
      try {
        buffer = await readFile(file)
      } catch (error) {
        throw new UserError(
          `读不到参考图：${path}`,
          400,
          'bad_reference',
          `${error && error.message ? error.message : error}。检查路径是否为本地绝对路径。`,
        )
      }
      const kind = sniffImage(buffer)
      if (!kind) throw new UserError(`不是 png / jpg / webp 图片：${path}`, 400, 'bad_reference')
      if (buffer.length > REFERENCE_BYTES) {
        throw new UserError(
          `参考图太大：${path}（${Math.round(buffer.length / 1024 / 1024)} MB，上限 8 MB）`,
          413,
          'reference_too_large',
        )
      }
      images.push(`data:${kind.mime};base64,${buffer.toString('base64')}`)
    }
    return { ...input, images: [...(Array.isArray(input.images) ? input.images : []), ...images] }
  }

  async function serveFile(name, res) {
    if (!/^[A-Za-z0-9._-]+\.(png|jpg|jpeg|webp)$/.test(name)) {
      sendJson(res, 404, { ok: false, error: { code: 'not_found', message: '没有这张图片。' } })
      return
    }
    const file = resolve(dir, name)
    if (!file.startsWith(dir + sep)) {
      sendJson(res, 404, { ok: false, error: { code: 'not_found', message: '没有这张图片。' } })
      return
    }
    try {
      const info = await stat(file)
      const buffer = await readFile(file)
      const kind = sniffImage(buffer) || { mime: 'application/octet-stream' }
      res.writeHead(200, {
        'Content-Type': kind.mime,
        'Content-Length': buffer.length,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Last-Modified': info.mtime.toUTCString(),
      })
      res.end(buffer)
    } catch {
      sendJson(res, 404, { ok: false, error: { code: 'not_found', message: '没有这张图片。' } })
    }
  }

  const handler = async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost')
    const path = url.pathname
    // 写操作（POST）的门禁：跨站网页打不出自定义头，no-cors 请求 Origin 也对不上。
    if (req.method === 'POST' && !sameOrigin(req)) {
      sendJson(res, 403, { ok: false, error: { code: 'forbidden_origin', message: '跨站请求被拒绝。' } })
      return
    }
    if (req.method === 'POST' && req.headers[CLIENT_HEADER] !== '1') {
      sendJson(res, 403, { ok: false, error: { code: 'forbidden', message: '缺少客户端标记头，请求被拒绝。' } })
      return
    }
    try {
      if (req.method === 'GET' && path === BRAND) {
        const png = await readFile(BRAND_FILE)
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': png.length,
          'Cache-Control': 'public, max-age=31536000, immutable',
        })
        res.end(png)
        return
      }
      if (req.method === 'GET' && path === API + 'status') {
        sendJson(res, 200, {
          ok: true,
          ready: Boolean(apiKey()),
          baseUrl: config.baseUrl,
          model: config.model,
          models: MODELS,
          areas: AREAS,
          ratios: RATIOS,
          defaultArea: config.defaultArea,
          maxImages: config.maxImages,
          maxReferences: REFERENCES_MAX,
          referenceBytes: REFERENCE_BYTES,
          outputDir: dir,
        })
        return
      }
      if (req.method === 'GET' && path === API + 'history') {
        sendJson(res, 200, { ok: true, images: await history(url.searchParams.get('limit')) })
        return
      }
      if (req.method === 'POST' && path === API + 'generate') {
        const body = await readBody(req, BODY_LIMIT)
        const result = await generate(body)
        sendJson(res, 200, result)
        return
      }
      if (req.method === 'POST' && path === API + 'open-folder') {
        await ensureDir()
        try {
          await openInFileManager(dir)
        } catch (error) {
          throw new UserError(
            `打不开文件夹：${error && error.message ? error.message : error}`,
            500,
            'open_failed',
            `目录是 ${dir}，可以手动打开。`,
          )
        }
        sendJson(res, 200, { ok: true, dir })
        return
      }
      if (req.method === 'GET' && path === API + 'albums') {
        sendJson(res, 200, { ok: true, albums: await albumList() })
        return
      }
      if (req.method === 'POST' && path === API + 'albums') {
        const body = await readBody(req)
        sendJson(res, 200, { ok: true, album: await createAlbum(body && body.name) })
        return
      }
      if (req.method === 'POST' && path === API + 'albums/rename') {
        const body = await readBody(req)
        sendJson(res, 200, { ok: true, album: await renameAlbum(String((body && body.albumId) || ''), body && body.name) })
        return
      }
      if (req.method === 'POST' && path === API + 'albums/delete') {
        const body = await readBody(req)
        await deleteAlbum(String((body && body.albumId) || ''))
        sendJson(res, 200, { ok: true })
        return
      }
      if (req.method === 'POST' && path === API + 'images/delete-batch') {
        const body = await readBody(req)
        const ids = Array.isArray(body && body.ids) ? body.ids.slice(0, INDEX_LIMIT) : []
        if (ids.length === 0) throw new UserError('没有要删的图。', 400, 'empty_ids')
        sendJson(res, 200, { ok: true, ...(await deleteImages(ids)) })
        return
      }
      if (req.method === 'POST' && path === API + 'images/delete') {
        const body = await readBody(req)
        sendJson(res, 200, { ok: true, ...(await deleteImage(String((body && body.id) || ''))) })
        return
      }
      if (req.method === 'POST' && path === API + 'albums/assign') {
        const body = await readBody(req)
        const result = await assignAlbumImage(String((body && body.imageId) || ''), String((body && body.albumId) || ''))
        sendJson(res, 200, { ok: true, ...result })
        return
      }
      if (req.method === 'POST' && path === API + 'albums/images') {
        const body = await readBody(req)
        const albumId = String((body && body.albumId) || '')
        const ids = Array.isArray(body && body.ids) ? body.ids.map((id) => String(id)).slice(0, INDEX_LIMIT) : []
        await setAlbumImages(albumId, ids)
        sendJson(res, 200, { ok: true })
        return
      }
      if (req.method === 'POST' && path === API + 'favorite') {
        const body = await readBody(req)
        sendJson(res, 200, { ok: true, ...(await setFavorite(String((body && body.id) || ''), Boolean(body && body.favorite))) })
        return
      }
      if (req.method === 'GET' && path.startsWith(FILE)) {
        await serveFile(decodeURIComponent(path.slice(FILE.length)), res)
        return
      }
      sendJson(res, 404, { ok: false, error: { code: 'not_found', message: '没有这个接口。' } })
    } catch (error) {
      const known = error instanceof UserError || (error && error.name === 'UserError')
      sendJson(res, known ? error.status : 500, {
        ok: false,
        error: {
          code: known ? error.code : 'internal_error',
          message: known ? error.message : `内部错误：${error && error.message ? error.message : error}`,
          hint: known ? error.hint || '' : '',
        },
      })
    }
  }

  const webServer = ctx.webServer
  if (webServer) {
    ctx.effect(() => webServer.register({ kind: 'prefix', path: ROUTE, handler }))
  }

  const tools = ctx.tools
  if (tools) {
    try {
      ctx.effect(() =>
        tools.register({
          name: 'generate_image',
        description:
          'Generate one or more images from a text prompt with MiniMax H3-Image (a paid MiniMax API). ' +
          'Pass image_paths to edit or riff on existing local images instead of starting from text alone. ' +
          'Use it when the user asks you to draw, design, illustrate or render a picture. ' +
          'Images are saved to a local folder and the result lists their absolute paths; call read_image on a path when the user should see it inline. ' +
          'Keep the prompt in the user\'s language and describe subject, composition, lighting, palette and style.',
        parameters: {
          type: 'object',
          properties: {
            prompt: {
              type: 'string',
              description: 'What to draw. Subject, composition, lighting, palette, style; up to 32000 characters.',
            },
            aspect_ratio: {
              type: 'string',
              enum: RATIOS.filter((ratio) => ratio !== 'auto'),
              description: 'Picture shape, e.g. 16:9 for a banner, 3:4 for a portrait. Omit to let the model decide.',
            },
            area: {
              type: 'string',
              enum: AREAS,
              description: 'Output area: 1K (1024x1024), 2K (default, 2048x2048), 4K (4096x4096).',
            },
            size: {
              type: 'string',
              description: 'Exact size as WIDTHxHEIGHT, e.g. 2720x1536. Overrides aspect_ratio and area.',
            },
            n: {
              type: 'integer',
              minimum: 1,
              maximum: 10,
              description: 'How many images to generate (1 by default).',
            },
            model: {
              type: 'string',
              enum: MODELS,
              description: 'Model id; defaults to the configured one (MiniMax-H3-Image).',
            },
            image_paths: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Optional local image files (png / jpg / webp, absolute paths) to use as reference images. ' +
                'With 1 or more files the request goes to the image edit endpoint; the prompt describes how to ' +
                'change them (e.g. "把第 1 张的背景换成海边"). Max 16 files, 8 MB each.',
            },
          },
          required: ['prompt'],
        },
        output: {
          schema: {
            type: 'object',
            properties: {
              ok: { type: 'boolean' },
              model: { type: 'string' },
              prompt: { type: 'string' },
              mode: { type: 'string' },
              references: { type: 'integer' },
              usage: { type: 'object' },
              outputDir: { type: 'string' },
              images: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    path: { type: 'string' },
                    width: { type: 'integer' },
                    height: { type: 'integer' },
                    size: { type: 'string' },
                  },
                },
              },
              failures: { type: 'array', items: { type: 'object' } },
            },
          },
          render(args, value) {
            const images = (value && value.images) || []
            const failures = (value && value.failures) || []
            const lines = [`已用 ${value && value.model ? value.model : 'MiniMax-H3-Image'} 生成 ${images.length} 张图片：`]
            for (const image of images) {
              const dims = image.width && image.height ? ` ${image.width}x${image.height}` : ''
              lines.push(`- ${image.path}${dims}`)
            }
            if (failures.length > 0) {
              lines.push(`失败 ${failures.length} 张：${failures.map((item) => item.message).join('；')}`)
            }
            lines.push('需要把图片显示在对话里时，对上面的路径调用 read_image。')
            return [{ type: 'text', text: lines.join('\n') }]
          },
        },
        timeoutMs: config.timeoutMs + 60000,
        async execute(args) {
          try {
            return await generate(await withLocalImages(args || {}))
          } catch (error) {
            if (error && error.name === 'UserError') {
              throw new Error(error.hint ? `${error.message} ${error.hint}` : error.message)
            }
            throw error
          }
        },
        }),
      )
    } catch (error) {
      try {
        console.warn('[dsh-h3-image] generate_image tool was not registered:', error)
      } catch {}
    }
  }
}
