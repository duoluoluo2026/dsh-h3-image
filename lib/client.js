/**
 * MiniMax H3-Image — Client half.
 *
 * The workbench lives in a right-sidebar tab (`sidebarRightTabs` + the
 * `sidebar.right.pane.tab` slot). The chip under the composer is just a
 * shortcut that opens that tab; nothing floats over the conversation.
 *
 * Layout and shapes follow the design in dsh-h3-image-design/panel.html; colors
 * come from the host theme tokens, so the pane follows DSH light/dark.
 *
 * The Host half serves /dsh-h3-image/api/* on the same origin.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-h3-image',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    const API = '/dsh-h3-image/api/'
    const BRAND_URL = '/dsh-h3-image/brand.png'
    const TAB_ID = 'h3-image'
    const TAB_KIND = 'h3-image'

    const RATIOS = [
      ['auto', '自动'],
      ['1:1', '1:1'],
      ['4:3', '4:3'],
      ['3:4', '3:4'],
      ['16:9', '16:9'],
      ['9:16', '9:16'],
      ['3:2', '3:2'],
      ['2:3', '2:3'],
      ['21:9', '21:9'],
    ]
    const AREAS = ['1K', '2K', '4K']
    // 参考图：面板里先压到 2048px 再转 data URL；接口只认 png / jpg / webp 的 data URL。
    const REFERENCE_MAX_EDGE = 2048
    const REFERENCE_MAX_BYTES = 40 * 1024 * 1024
    const REFERENCES_MAX = 8
    /** 创作记录一次拉取/最多铺开的张数（服务端上限 60，索引最多留 240 条）。 */
    const HISTORY_LIMIT = 60
    const MODELS = [
      {
        id: 'MiniMax-H3-Image',
        name: 'MiniMax H3-Image',
        sub: '标准模型：细节完整，支持 1K / 2K / 4K',
        badge: '标准',
      },
      {
        id: 'MiniMax-H3-Image-Highspeed',
        name: 'MiniMax H3-Image',
        sub: '高速模型：出图更快，适合先试构图',
        badge: '高速',
      },
    ]

    const bus = { lang: 'zh' }
    function t(zh, en) {
      return bus.lang === 'en' ? en : zh
    }

    /** 用户选的图片 → 2048px 以内的 data URL（接口参考图的格式）。 */
    async function toReference(file) {
      if (!file || !/^image\//i.test(file.type || '')) {
        throw new Error(t('这不是图片：选 png / jpg / webp 文件。', 'That is not an image; use a png, jpg or webp file.'))
      }
      if (file.size > REFERENCE_MAX_BYTES) {
        throw new Error(t('图片太大（超过 40 MB），先压一下再试。', 'The image is larger than 40 MB; compress it first.'))
      }
      let bitmap
      try {
        bitmap = await createImageBitmap(file)
      } catch {
        throw new Error(t('这张图打不开（HEIC 之类暂时不支持）。', 'This image could not be decoded (HEIC is not supported yet).'))
      }
      try {
        const longest = Math.max(bitmap.width, bitmap.height)
        const shortest = Math.min(bitmap.width, bitmap.height)
        if (shortest < 128) throw new Error(t('图片太小：宽高至少 128px。', 'The image is too small: at least 128px per side.'))
        if (longest / shortest > 4) throw new Error(t('这张图太长或太扁（超过 4:1），裁一下再用。', 'The image is longer than 4:1; crop it first.'))
        const scale = Math.min(1, REFERENCE_MAX_EDGE / longest)
        const width = Math.max(1, Math.round(bitmap.width * scale))
        const height = Math.max(1, Math.round(bitmap.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) throw new Error(t('这个环境画不了 canvas。', 'Canvas is not available here.'))
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, width, height)
        context.drawImage(bitmap, 0, 0, width, height)
        return {
          url: canvas.toDataURL('image/jpeg', 0.9),
          width,
          height,
          name: (file && file.name) || t('剪贴板图片', 'clipboard image'),
        }
      } finally {
        if (bitmap && typeof bitmap.close === 'function') bitmap.close()
      }
    }

    /** 把一张图（data URL 或同源地址）转成 PNG 写进剪贴板。 */
    async function copyImageToClipboard(source, width, height) {
      if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' || typeof ClipboardItem !== 'function') {
        throw new Error('unsupported')
      }
      const blob = await new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => {
          try {
            const canvas = document.createElement('canvas')
            canvas.width = image.naturalWidth || width || 1024
            canvas.height = image.naturalHeight || height || 1024
            const context = canvas.getContext('2d')
            if (!context) return reject(new Error('canvas'))
            context.fillStyle = '#ffffff'
            context.fillRect(0, 0, canvas.width, canvas.height)
            context.drawImage(image, 0, 0)
            canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('blob'))), 'image/png')
          } catch (error) {
            reject(error)
          }
        }
        image.onerror = () => reject(new Error('decode'))
        image.src = source
      })
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    }

    /* ------------------------------------------------------------------ css */

    const CSS = `
.h3-dock{display:inline-flex;align-items:center}
.h3-chip{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;line-height:1;cursor:pointer;
  transition:background .15s,border-color .15s}
.h3-chip:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}
.h3-chip:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:2px}

.h3-pane{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  font:400 13px/1.55 inherit}
.h3-pane *{box-sizing:border-box}
.h3-i{width:16px;height:16px;flex:none;display:block;fill:none;stroke:currentColor;
  stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.h3-i--12{width:12px;height:12px;stroke-width:1.8}
.h3-i--14{width:14px;height:14px;stroke-width:1.7}
.h3-i--22{width:22px;height:22px;stroke-width:1.5}

.h3-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;
  padding:10px 12px 12px;display:flex;flex-direction:column;gap:8px}
.h3-body::-webkit-scrollbar{width:10px}
.h3-body::-webkit-scrollbar-track{background:transparent}
.h3-body::-webkit-scrollbar-thumb{background:var(--dsw-alias-bg-layer-3);
  border:3px solid var(--dsw-alias-bg-base);border-radius:999px}

.h3-card{position:relative;flex:none;padding:12px;border:1px solid var(--dsw-alias-border-l1);
  border-radius:14px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 1px 2px rgba(0,0,0,.06)}
.h3-label{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);letter-spacing:.01em}

/* model */
.h3-model{display:grid;grid-template-columns:44px minmax(0,1fr) auto;align-items:center;gap:12px;
  padding:13px 12px 13px 14px}
.h3-thumb{position:relative;width:44px;height:44px;flex:none;overflow:hidden;
  border-radius:12px;background:var(--dsw-alias-bg-layer-2);box-shadow:0 0 0 1px var(--dsw-alias-border-l1)}
.h3-thumb img{display:block;width:100%;height:100%;object-fit:cover}
.h3-thumb::after{content:"";position:absolute;inset:0;border-radius:inherit;
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
.h3-model-txt{min-width:0}
.h3-model-name{font-size:15px;font-weight:600;line-height:1.3;letter-spacing:-.01em;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h3-model-sub{margin-top:2px;font-size:12px;line-height:1.4;color:var(--dsw-alias-label-secondary);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h3-model-id{margin-top:3px;font:400 12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h3-switch{display:inline-flex;align-items:center;gap:2px;margin:-4px -4px -4px 0;height:28px;
  padding:0 4px 0 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-tertiary);
  font:500 12px/1 inherit;cursor:pointer;transition:background .18s,color .18s}
.h3-switch:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-switch:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:1px}

/* warnings */
.h3-warn{display:flex;flex-direction:column;gap:6px;padding:12px 14px;flex:none;
  border:1px solid var(--dsw-alias-state-warn-primary);border-left-width:2px;border-radius:14px;
  background:var(--dsw-alias-bg-layer-1)}
.h3-warn-h{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;
  color:var(--dsw-alias-state-warn-primary)}
.h3-warn p{margin:0;font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary)}
.h3-warn code{padding:1px 4px;border-radius:4px;background:var(--dsw-alias-bg-layer-2);
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;
  color:var(--dsw-alias-label-primary)}
.h3-err{flex:none;padding:10px 12px;border:1px solid var(--dsw-alias-state-error-primary);
  border-left-width:2px;border-radius:12px;background:var(--dsw-alias-bg-layer-1);
  font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary)}
.h3-err b{display:block;font-weight:600;margin-bottom:2px;color:var(--dsw-alias-state-error-primary)}

/* prompt */
.h3-prompt{padding:12px 14px 10px}
.h3-p-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.h3-tools{position:relative;display:flex;align-items:center;gap:1px;margin-right:-6px}
.h3-tool{width:28px;height:28px;display:grid;place-items:center;border:0;border-radius:8px;
  background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:background .18s,color .18s}
.h3-tool:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-tool:disabled{opacity:.45;cursor:default;background:transparent}
.h3-tool:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:1px}
.h3-menu{position:absolute;top:32px;right:0;z-index:6;width:240px;padding:5px;overflow:hidden;
  border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-overlay);
  box-shadow:0 12px 32px rgba(0,0,0,.28)}
.h3-menu-h{padding:5px 8px 6px;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.h3-menu-item{display:block;width:100%;padding:7px 8px;border:0;border-radius:6px;background:transparent;
  color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:1.45;text-align:left;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
.h3-menu-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.h3-editor{padding:8px 2px 0}
.h3-ed{display:block;width:100%;min-height:58px;padding:0;border:0;outline:none;resize:none;
  background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.6;
  overflow-wrap:anywhere}
.h3-ed::placeholder{color:var(--dsw-alias-label-tertiary)}
.h3-ed:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:3px;border-radius:4px}
.h3-p-foot{display:flex;align-items:flex-end;justify-content:space-between;gap:8px;margin-top:6px}
.h3-count{font-size:12px;line-height:1;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.h3-grip{width:12px;height:12px;fill:none;stroke:var(--dsw-alias-label-tertiary);stroke-width:1.5;
  stroke-linecap:round;opacity:.65}

/* reference image */
.h3-ref{padding:12px}
.h3-ref-head{position:relative;display:flex;align-items:center;gap:2px}
.h3-info{width:24px;height:24px;margin-left:-2px;display:grid;place-items:center;border:0;border-radius:8px;
  background:transparent;color:var(--dsw-alias-label-tertiary);cursor:help;transition:background .18s,color .18s}
.h3-info:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
.h3-info:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:1px}
.h3-link{margin-left:auto;margin-right:-4px;display:inline-flex;align-items:center;gap:4px;height:24px;
  padding:0 6px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-tertiary);
  font:500 12px/1 inherit;cursor:pointer;transition:background .18s,color .18s}
.h3-link:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-link:disabled{opacity:.45;cursor:default;background:transparent}
.h3-link:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:1px}
.h3-ref-menu{position:absolute;top:28px;right:0;z-index:6;width:232px;padding:8px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-overlay);
  box-shadow:0 12px 32px rgba(0,0,0,.28)}
.h3-ref-menu-h{padding:0 2px 6px;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.h3-ref-menu-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.h3-ref-menu-tile{position:relative;display:block;width:100%;aspect-ratio:4/3;padding:0;overflow:hidden;
  border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-2);
  cursor:pointer}
.h3-ref-menu-tile img{display:block;width:100%;height:100%;object-fit:cover}
.h3-ref-menu-tile:hover{border-color:var(--dsw-alias-brand-primary)}
.h3-ref-menu-tile:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:1px}
.h3-ref-body{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:9px}
.h3-drop{width:76px;height:68px;flex:none;display:flex;align-items:center;justify-content:center;
  border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-base);
  transition:border-color .18s,background .18s}
.h3-drop:hover{border-color:var(--dsw-alias-brand-primary)}
.h3-drop--over{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary-soft)}
.h3-drop--full{display:none}
.h3-drop-act{flex:1 1 0;align-self:stretch;display:grid;place-items:center;padding:0;border:0;border-radius:9px;
  background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background .18s,color .18s}
.h3-drop-act:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-drop-act:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:-2px}
.h3-drop-act .h3-i{width:18px;height:18px;stroke-width:1.7}
.h3-drop-sep{width:1px;height:20px;flex:none;background:var(--dsw-alias-border-l1)}
.h3-ref-txt{margin-top:8px}
.h3-ref-txt p{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary)}
.h3-ref-txt p + p{margin-top:2px}
.h3-ref-filled{position:relative;width:104px;height:68px;flex:none;overflow:hidden;border-radius:10px;
  border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-skeleton)}
.h3-ref-filled img{display:block;width:100%;height:100%;object-fit:cover}
.h3-ref-btn{position:absolute;top:5px;width:26px;height:26px;display:grid;place-items:center;padding:0;
  border:0;border-radius:6px;background:rgba(12,14,17,.62);color:#f2f4f7;cursor:pointer;
  transition:background .18s,color .18s}
.h3-ref-btn .h3-i{width:13px;height:13px;stroke-width:1.8}
.h3-ref-btn--copy{left:5px}
.h3-ref-btn--copy:hover{background:rgba(12,14,17,.88)}
.h3-ref-btn--del{right:5px;color:#ff8a85}
.h3-ref-btn--del:hover{background:#ff8a85;color:#1b1d22}
.h3-ref-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:2px}
.h3-ref-err{margin:6px 0 0;font-size:12px;line-height:1.55;color:var(--dsw-alias-state-error-primary)}

/* segmented */
.h3-segs{display:grid;gap:6px;margin-top:10px}
.h3-segs--r{grid-template-columns:repeat(auto-fit,minmax(48px,1fr))}
.h3-segs--3{grid-template-columns:repeat(3,minmax(0,1fr))}
.h3-seg{height:34px;display:flex;align-items:center;justify-content:center;padding:0 2px;
  border:1px solid transparent;border-radius:10px;background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-secondary);font:500 12px/1 inherit;font-variant-numeric:tabular-nums;
  white-space:nowrap;cursor:pointer;transition:background .18s,color .18s,border-color .18s}
.h3-seg:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-seg[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary);
  background:var(--dsw-alias-brand-primary-soft);color:var(--dsw-alias-label-secondary);font-weight:600}
.h3-seg:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:2px}

/* quality */
.h3-q-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.h3-num{display:flex;align-items:center;gap:6px}
.h3-num-label{font-size:12px;color:var(--dsw-alias-label-tertiary)}
.h3-step{display:flex;align-items:center;height:26px;overflow:hidden;border:1px solid var(--dsw-alias-border-l1);
  border-radius:8px;background:var(--dsw-alias-bg-base)}
.h3-step-btn{width:24px;height:24px;display:grid;place-items:center;border:0;background:transparent;
  color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background .18s,color .18s}
.h3-step-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-step-btn:disabled{opacity:.4;cursor:default;background:transparent}
.h3-step-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:-2px}
.h3-step-val{min-width:22px;text-align:center;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);
  font-variant-numeric:tabular-nums}
.h3-hint{display:flex;align-items:center;gap:5px;margin:9px 0 0;font-size:12px;line-height:1.5;
  color:var(--dsw-alias-label-tertiary)}
.h3-hint .h3-i{opacity:.85}

/* recent */
.h3-recent{padding:12px}
.h3-r-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:10px}
.h3-r-meta{font-size:12px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}.h3-r-right{display:flex;align-items:center;gap:4px;min-width:0}
.h3-pick-btn{height:24px;padding:0 6px;border:0;border-radius:6px;background:transparent;
  color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;line-height:1;cursor:pointer;
  transition:background .18s,color .18s}
.h3-pick-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-pick-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:1px}
.h3-pick-bar{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.h3-pick-count{flex:1;min-width:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.h3-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.h3-tile{position:relative;display:block;width:100%;aspect-ratio:16/9;padding:0;
  border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-base)}
.h3-tile-open{position:absolute;inset:0;display:block;width:100%;height:100%;padding:0;overflow:hidden;border-radius:10px;border:0;
  background:transparent;cursor:zoom-in}
.h3-tile img{display:block;width:100%;height:100%;object-fit:cover;transition:transform .24s}
.h3-tile:hover img{transform:scale(1.035)}
.h3-tile-open:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:-2px}
.h3-tile-copy{position:absolute;top:5px;right:5px;width:26px;height:26px;display:grid;place-items:center;
  padding:0;cursor:pointer;border:0;border-radius:6px;background:rgba(12,14,17,.62);color:#f2f4f7;
  transition:background .18s,color .18s}
.h3-tile-copy .h3-i{width:13px;height:13px;stroke-width:1.8}
.h3-tile-copy:hover{background:rgba(12,14,17,.88)}
.h3-tile-copy.is-done{background:var(--dsw-alias-brand-primary);color:#fff}
.h3-tile-copy:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:2px}
.h3-tile-gear{position:absolute;z-index:2;right:5px;bottom:5px;width:26px;height:26px;display:grid;
  place-items:center;padding:0;cursor:pointer;border:0;border-radius:6px;background:rgba(12,14,17,.62);
  color:#f2f4f7;transition:background .18s,color .18s}
.h3-tile-gear .h3-i{width:14px;height:14px;stroke-width:1.6}
.h3-tile-gear:hover{background:rgba(12,14,17,.88)}
.h3-tile-gear:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:2px}
.h3-tile-menu{position:absolute;z-index:4;right:5px;bottom:35px;width:152px;max-height:152px;overflow-y:auto;padding:5px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-overlay);
  box-shadow:0 12px 28px rgba(0,0,0,.32)}
.h3-tile-menu button{display:flex;align-items:center;gap:7px;width:100%;height:28px;padding:0 8px;border:0;
  border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;
  line-height:1;text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.h3-tile-menu button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-tile-menu .h3-i{width:13px;height:13px;stroke-width:1.7;flex:none}
.h3-tile-menu .h3-menu-sep{height:1px;margin:4px 6px;background:var(--dsw-alias-border-l1)}
.h3-tile-menu .h3-menu-empty{padding:4px 8px 2px;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.h3-tile-menu button.is-danger{color:var(--dsw-alias-state-error-primary)}
.h3-tile-menu button.is-danger:hover{background:var(--dsw-alias-state-error-primary);color:#fff}

/* tabs + favorites + albums */
.h3-tabs{display:flex;align-items:center;gap:14px;margin-left:-1px}
.h3-tab{position:relative;padding:4px 0 6px;border:0;background:transparent;cursor:pointer;
  font:500 12px/1.25 inherit;color:var(--dsw-alias-label-tertiary);transition:color .18s}
.h3-tab:hover{color:var(--dsw-alias-label-secondary)}
.h3-tab.is-on{color:var(--dsw-alias-label-primary);font-weight:600}
.h3-tab.is-on::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:2px;
  background:var(--dsw-alias-brand-primary)}
.h3-tab:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:3px;border-radius:4px}
.h3-tile-star{position:absolute;z-index:2;top:5px;left:5px;width:26px;height:26px;display:grid;place-items:center;
  padding:0;cursor:pointer;border:0;border-radius:6px;background:rgba(12,14,17,.62);color:#f2f4f7;
  transition:background .18s,color .18s}
.h3-tile-star .h3-i{width:13px;height:13px;stroke-width:1.8}
.h3-tile-star:hover{background:rgba(12,14,17,.88)}
.h3-tile-star.is-on{color:#ffcf5c}
.h3-tile-star.is-on .h3-i{fill:currentColor;stroke:currentColor}
.h3-tile-star:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:2px}
.h3-tile-pick{position:absolute;inset:0;display:block;width:100%;height:100%;padding:0;border:0;
  background:transparent;cursor:pointer}
.h3-tile.is-picked{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.h3-tile-pick:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:-2px}
.h3-pick-dot{position:absolute;top:6px;right:6px;width:20px;height:20px;display:grid;place-items:center;
  border-radius:50%;border:2px solid #fff;background:rgba(12,14,17,.45);color:#fff}
.h3-pick-dot.is-on{background:var(--dsw-alias-brand-primary);border-color:#fff}
.h3-pick-dot .h3-i{width:11px;height:11px;stroke-width:2.4}
.h3-albums{display:flex;flex-direction:column;gap:6px}

.h3-album-name{flex:1;min-width:0;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.h3-album-count{flex:none;font-size:12px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.h3-album-new{display:flex;gap:6px;margin-top:2px}
.h3-input{flex:1;min-width:0;height:30px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);
  border-radius:8px;background:var(--dsw-alias-bg-base);color:inherit;font:inherit;font-size:12px}
.h3-input:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:-1px;border-color:transparent}
.h3-btn{height:30px;padding:0 10px;border:0;border-radius:8px;background:var(--dsw-alias-brand-primary);
  color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.h3-btn:disabled{opacity:.5;cursor:default}
.h3-btn--ghost{background:transparent;border:1px solid var(--dsw-alias-border-l1);
  color:var(--dsw-alias-label-secondary);font-weight:500}
.h3-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:2px}
.h3-btn--danger{background:var(--dsw-alias-state-error-primary);color:#fff}
.h3-input--inline{height:28px;font-size:13px}
.h3-album-more{flex:none;width:26px;height:26px;display:grid;place-items:center;padding:0;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:transparent;
  color:var(--dsw-alias-label-secondary);transition:background .18s,color .18s}
.h3-album-more:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-album-more:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:1px}
.h3-album-menu{position:absolute;top:34px;right:0;z-index:6;width:150px;padding:5px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-overlay);
  box-shadow:0 12px 28px rgba(0,0,0,.3)}
.h3-album-menu button{display:block;width:100%;height:28px;padding:0 8px;border:0;border-radius:6px;
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;
  line-height:1;text-align:left;cursor:pointer}
.h3-album-menu button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-album-menu button.is-danger{color:var(--dsw-alias-state-error-primary)}
.h3-album-confirm{margin-bottom:8px}
.h3-album-card{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:transparent}
.h3-album-card.is-open{background:var(--dsw-alias-bg-layer-2)}
.h3-album-row{position:relative;display:flex;align-items:center;gap:6px;padding:0 8px 0 2px;min-height:38px}
.h3-album-toggle{flex:1;min-width:0;display:flex;align-items:center;gap:6px;height:38px;padding:0 6px;
  border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.h3-album-toggle:hover{color:var(--dsw-alias-label-primary)}
.h3-album-toggle .h3-i{flex:none;transition:transform .18s}
.h3-album-card.is-open .h3-album-toggle .h3-i{transform:rotate(90deg)}
.h3-album-body{padding:0 10px 10px}
.h3-album-pick{margin-top:8px;width:100%}
.h3-albums > .h3-album-new{margin-top:4px}
.h3-album-card .h3-album-menu{top:36px;right:6px}
.h3-album-tip{margin:0 0 8px;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-tertiary)}
.h3-empty-line{margin:6px 0 2px;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-tertiary)}
.h3-tile-cap{position:absolute;left:6px;bottom:6px;padding:2px 6px;border-radius:5px;
  background:rgba(12,14,17,.62);color:#f2f4f7;
  font:500 12px/1.2 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.02em}
.h3-tile--skel{display:grid;place-items:center;cursor:default;background:var(--dsw-alias-bg-layer-2);
  border-color:var(--dsw-alias-border-l1)}
.h3-tile--skel::after{content:"";position:absolute;inset:0;
  background:linear-gradient(100deg,transparent 22%,var(--dsw-alias-bg-layer-3) 46%,transparent 70%);
  background-size:220% 100%;animation:h3-shim 1.5s linear infinite;opacity:.5}
.h3-skel-t{position:relative;z-index:1;font-size:12px;color:var(--dsw-alias-label-tertiary)}
@keyframes h3-shim{from{background-position:140% 0}to{background-position:-40% 0}}
.h3-body-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
  height:88px;padding:0 16px;text-align:center;border:1px dashed var(--dsw-alias-border-l2);
  border-radius:10px;background:var(--dsw-alias-bg-base)}
.h3-body-empty .h3-i{color:var(--dsw-alias-label-tertiary);opacity:.75;margin-bottom:3px}
.h3-empty-t{margin:0;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.h3-empty-s{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}

/* foot */
.h3-foot{flex:none;padding:10px 12px 12px;border-top:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-alias-bg-base);box-shadow:0 -8px 24px rgba(0,0,0,.06)}
.h3-foot-row{display:flex;align-items:center;gap:8px;min-width:0;margin-bottom:10px;height:22px}
.h3-ready{display:inline-flex;align-items:center;gap:5px;flex:none;font-size:12px;font-weight:600;
  color:var(--dsw-alias-brand-primary)}
.h3-ready--off{color:var(--dsw-alias-state-warn-primary)}
.h3-dot{width:5px;height:5px;flex:none;border-radius:50%;background:var(--dsw-alias-brand-primary);
  box-shadow:0 0 0 3px var(--dsw-alias-brand-primary-soft)}
.h3-ready--off .h3-dot{background:var(--dsw-alias-state-warn-primary);box-shadow:none}
.h3-save{display:flex;align-items:center;gap:5px;flex:1;min-width:0;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.h3-path{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:-.01em}
.h3-open{flex:none;width:26px;height:26px;display:grid;place-items:center;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:transparent;
  color:var(--dsw-alias-label-secondary);transition:background .18s,color .18s}
.h3-open:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.h3-open:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:1px}
.h3-cta-row{display:flex;gap:8px}
.h3-cta{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;height:46px;border:0;
  border-radius:12px;background:var(--dsw-alias-button-primary-fill);color:#fff;
  font:700 15px/1 inherit;letter-spacing:.02em;cursor:pointer;
  box-shadow:0 4px 12px rgba(0,0,0,.18);transition:filter .18s,transform .18s}
.h3-cta .h3-i{stroke-width:1.9}
.h3-cta:hover{background:var(--dsw-alias-button-primary-hover)}
.h3-cta:active{transform:translateY(1px)}
.h3-cta:disabled{background:var(--dsw-alias-button-primary-dimmed);color:#ffffff;
  box-shadow:none;cursor:not-allowed;filter:none;transform:none}
.h3-cta:focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:2px}
.h3-cta-note{font-size:12px;font-weight:600;letter-spacing:0;opacity:.72;font-variant-numeric:tabular-nums}
.h3-cancel{flex:none;width:84px;height:46px;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);
  border-radius:12px;background:transparent;color:var(--dsw-alias-label-secondary);
  font:600 13px/1 inherit;transition:background .18s}
.h3-cancel:hover{background:var(--dsw-alias-interactive-bg-hover)}
.h3-spin{width:14px;height:14px;flex:none;border-radius:50%;
  border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);
  animation:h3-spin .9s linear infinite}
@keyframes h3-spin{to{transform:rotate(360deg)}}

/* viewer */
.h3-light{position:absolute;inset:0;z-index:20;display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:10px;padding:14px;background:rgba(0,0,0,.84);cursor:zoom-out}
.h3-light img{max-width:100%;max-height:70%;border-radius:8px;box-shadow:0 16px 48px rgba(0,0,0,.5)}
.h3-light-cap{color:#f2f4f7;font:500 12px/1.2 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  background:rgba(255,255,255,.14);padding:4px 10px;border-radius:999px}
.h3-light a{color:#fff;font-size:12px;text-decoration:none;padding:4px 10px;border-radius:8px;
  border:1px solid rgba(255,255,255,.3)}
.h3-light a:hover{background:rgba(255,255,255,.12)}

@media (prefers-reduced-motion: reduce){
  .h3-tile--skel::after,.h3-spin{animation:none}
  .h3-tile img{transition:none}
}
`

    /* ------------------------------------------------------------- components */

    function Icon(props) {
      return h(
        'svg',
        { className: 'h3-i ' + (props.size ? 'h3-i--' + props.size : ''), viewBox: '0 0 24 24', 'aria-hidden': 'true' },
        props.children,
      )
    }

    function IconSparkle(props) {
      return h(
        'svg',
        { width: props.size || 16, height: props.size || 16, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
        h('path', {
          d: 'M12 3.2l1.9 5.05L18.9 10.2l-5 1.95L12 17.2l-1.9-5.05L5.1 10.2l5-1.95z',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M18.4 15.2l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8z',
          fill: 'currentColor',
        }),
      )
    }

    class CrashGuard extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }
      static getDerivedStateFromError(error) {
        return { error }
      }
      componentDidCatch(error) {
        try {
          console.error('[dsh-h3-image] pane crashed', error)
        } catch {}
      }
      render() {
        if (!this.state.error) return this.props.children
        const message = String((this.state.error && this.state.error.message) || this.state.error)
        return h(
          'div',
          { className: 'h3-pane' },
          h(
            'div',
            { className: 'h3-body' },
            h('div', { className: 'h3-card' }, h('div', { className: 'h3-label' }, t('生图面板出错', 'Image pane failed'))),
            h('div', { className: 'h3-err' }, h('b', null, t('渲染失败', 'Render failed')), message),
            h(
              'p',
              { className: 'h3-hint' },
              t('切到别的标签再切回来通常能恢复。', 'Switch to another tab and back.'),
            ),
          ),
        )
      }
    }

    function Pane(props) {
      // The right-sidebar slot hands every pane its own tab hook context; its
      // `tab.actions.close()` closes just this tab (the sidebar service itself
      // only exposes openTab()).
      const useTabInfo = props && props.useTabInfo
      const tabInfo = typeof useTabInfo === 'function' ? useTabInfo() : null
      const [status, setStatus] = useState(null)
      const [prompt, setPrompt] = useState('')
      const [ratio, setRatio] = useState('auto')
      const [area, setArea] = useState('2K')
      const [count, setCount] = useState(1)
      const [modelIndex, setModelIndex] = useState(0)
      const [busy, setBusy] = useState(false)
      const [elapsed, setElapsed] = useState(0)
      const [error, setError] = useState(null)
      const [images, setImages] = useState([])
      const [viewer, setViewer] = useState(null)
      const [historyOpen, setHistoryOpen] = useState(false)
      const [expanded, setExpanded] = useState(false)
      const [folderNote, setFolderNote] = useState('')
      const [copiedTile, setCopiedTile] = useState('')
      const [references, setReferences] = useState([])
      const [refError, setRefError] = useState('')
      const [refNote, setRefNote] = useState('')
      const [refMenuOpen, setRefMenuOpen] = useState(false)
      const [dragOver, setDragOver] = useState(false)
      const [albums, setAlbums] = useState([])
      const [tab, setTab] = useState('mine')
      const [albumId, setAlbumId] = useState('')
      const [albumEditing, setAlbumEditing] = useState(false)
      const [draftIds, setDraftIds] = useState([])
      const [albumName, setAlbumName] = useState('')
      const [creatingAlbum, setCreatingAlbum] = useState(false)
      const [savingAlbum, setSavingAlbum] = useState(false)
      const [menuFor, setMenuFor] = useState('')
      const [menuAlbums, setMenuAlbums] = useState(false)
      const [tileNote, setTileNote] = useState('')
      const [albumMenuFor, setAlbumMenuFor] = useState('')
      const [confirmImage, setConfirmImage] = useState('')
      const [picking, setPicking] = useState(false)
      const [pickIds, setPickIds] = useState([])
      const [confirmBatch, setConfirmBatch] = useState(false)
      const [renaming, setRenaming] = useState(false)
      const [renameName, setRenameName] = useState('')
      const [renameBusy, setRenameBusy] = useState(false)
      const [confirmDelete, setConfirmDelete] = useState(false)
      const [deletingAlbum, setDeletingAlbum] = useState(false)
      const abortRef = useRef(null)
      const rootRef = useRef(null)
      const menuRef = useRef(null)
      const refMenuRef = useRef(null)
      const fileRef = useRef(null)
      const textRef = useRef(null)

      const model = MODELS[modelIndex] || MODELS[0]

      async function loadHistory() {
        try {
          const response = await fetch(API + 'history?limit=' + HISTORY_LIMIT, { credentials: 'same-origin', cache: 'no-store' })
          const value = await response.json()
          if (value && value.ok && Array.isArray(value.images)) setImages(value.images)
        } catch {}
      }

      async function loadAlbums() {
        try {
          const response = await fetch(API + 'albums', { credentials: 'same-origin', cache: 'no-store' })
          const value = await response.json()
          if (value && value.ok && Array.isArray(value.albums)) setAlbums(value.albums)
        } catch {}
      }

      useEffect(() => {
        let alive = true
        fetch(API + 'status', { credentials: 'same-origin', cache: 'no-store' })
          .then((response) => response.json())
          .then((value) => {
            if (!alive || !value) return
            setStatus(value)
            if (value.defaultArea) setArea(value.defaultArea)
            if (value.model) {
              const index = MODELS.findIndex((item) => item.id === value.model)
              if (index >= 0) setModelIndex(index)
            }
          })
          .catch(() => {
            if (alive) setStatus({ ok: false, ready: false })
          })
        loadHistory()
        loadAlbums()
        return () => {
          alive = false
        }
      }, [])

      useEffect(() => {
        if (!busy) return
        const started = Date.now()
        setElapsed(0)
        const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000)
        return () => clearInterval(timer)
      }, [busy])

      useEffect(() => {
        if (!historyOpen) return
        const onDown = (event) => {
          if (menuRef.current && !menuRef.current.contains(event.target)) setHistoryOpen(false)
        }
        document.addEventListener('mousedown', onDown)
        return () => document.removeEventListener('mousedown', onDown)
      }, [historyOpen])

      useEffect(() => {
        if (!refMenuOpen) return
        const onDown = (event) => {
          if (refMenuRef.current && !refMenuRef.current.contains(event.target)) setRefMenuOpen(false)
        }
        document.addEventListener('mousedown', onDown)
        return () => document.removeEventListener('mousedown', onDown)
      }, [refMenuOpen])

      useEffect(
        () => () => {
          try {
            if (abortRef.current) abortRef.current.abort()
          } catch {}
        },
        [],
      )

      // Publish this tab's close action so the composer chip can toggle it.
      useEffect(() => {
        ui.paneEl = rootRef.current
        const actions = tabInfo && tabInfo.tab && tabInfo.tab.actions
        const close = actions && actions.close
        ui.closeTab = typeof close === 'function' ? close : null
      })
      useEffect(
        () => () => {
          ui.closeTab = null
          ui.paneEl = null
        },
        [],
      )

      const ready = Boolean(status && status.ready)
      const connected = !status || status.ok !== false
      const recentPrompts = []
      for (const image of images) {
        const text = (image.prompt || '').trim()
        if (text && recentPrompts.indexOf(text) < 0) recentPrompts.push(text)
        if (recentPrompts.length >= 6) break
      }

      async function generate() {
        const text = prompt.trim()
        if (!text || busy) return
        setBusy(true)
        setError(null)
        setHistoryOpen(false)
        const controller = new AbortController()
        abortRef.current = controller
        try {
          const response = await fetch(API + 'generate', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: text,
              aspect_ratio: ratio,
              area,
              n: count,
              model: model.id,
              images: references.length ? references.map((item) => item.url) : undefined,
            }),
            signal: controller.signal,
          })
          const payload = await response.json().catch(() => null)
          if (!payload || !payload.ok) {
            const info = (payload && payload.error) || {}
            setError({
              title: info.message || t(`请求失败（HTTP ${response.status}）`, `Request failed (HTTP ${response.status})`),
              hint: info.hint || '',
            })
            return
          }
          if (Array.isArray(payload.images) && payload.images.length > 0) {
            await loadHistory()
            await loadAlbums()
          }
          if (Array.isArray(payload.failures) && payload.failures.length > 0) {
            setError({
              title: t(`有 ${payload.failures.length} 张没有生成成功`, `${payload.failures.length} image(s) failed`),
              hint: payload.failures.map((item) => item.message).join('；'),
            })
          }
        } catch (caught) {
          if (caught && caught.name === 'AbortError') {
            setError({ title: t('已取消这次生成', 'Generation cancelled'), hint: '' })
          } else {
            setError({
              title: t('请求失败', 'Request failed'),
              hint: String(caught && caught.message ? caught.message : caught),
            })
          }
        } finally {
          setBusy(false)
          abortRef.current = null
        }
      }

      function cancel() {
        try {
          if (abortRef.current) abortRef.current.abort()
        } catch {}
      }

      async function paste() {
        try {
          const text = await navigator.clipboard.readText()
          if (text) setPrompt(text)
        } catch {
          if (textRef.current) textRef.current.focus()
        }
      }

      async function addReference(file) {
        try {
          const next = await toReference(file)
          let full = false
          setReferences((list) => {
            if (list.length >= REFERENCES_MAX) {
              full = true
              return list
            }
            return [...list, next]
          })
          if (full) {
            setRefError(t(`最多 ${REFERENCES_MAX} 张参考图，先删一张再添加。`, `Up to ${REFERENCES_MAX} references; remove one first.`))
            return
          }
          setRefError('')
          setRefNote('')
        } catch (error) {
          setRefError(error && error.message ? error.message : String(error))
        }
      }

      function removeReference(index) {
        setReferences((list) => list.filter((_, position) => position !== index))
        setRefError('')
        setRefNote('')
      }

      async function copyReference(index) {
        const item = references[index]
        if (!item) return
        try {
          await copyImageToClipboard(item.url, item.width, item.height)
          setRefError('')
          setRefNote(t('已复制到剪贴板，可以粘到别处', 'Copied to the clipboard'))
          setTimeout(() => setRefNote(''), 1800)
        } catch {
          setRefError(t('这个环境写不了剪贴板：可以对着缩略图右键另存。', 'This environment cannot write images to the clipboard.'))
        }
      }

      async function copyTile(image) {
        try {
          await copyImageToClipboard(image.url, image.width, image.height)
          setError(null)
          setCopiedTile(image.id)
          setTimeout(() => setCopiedTile(''), 1600)
        } catch {
          setError({
            title: t('复制失败', 'Copy failed'),
            hint: t('这个环境没法把图片写进剪贴板，可以点开大图右键另存。', 'This environment cannot write images to the clipboard.'),
          })
        }
      }

      async function pasteReference() {
        try {
          if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
            throw new Error(
              t('这个环境读不了剪贴板：用左边的添加选文件，或直接 Ctrl+V。', 'Clipboard read is unavailable; use Add or press Ctrl+V.'),
            )
          }
          const items = await navigator.clipboard.read()
          let added = 0
          for (const item of items) {
            const type = (item.types || []).find((value) => /^image\//i.test(value))
            if (!type) continue
            await addReference(await item.getType(type))
            added += 1
            if (added >= REFERENCES_MAX) break
          }
          if (!added) throw new Error(t('剪贴板里没有图片。', 'There is no image on the clipboard.'))
        } catch (error) {
          setRefError(error && error.message ? error.message : String(error))
        }
      }

      function onRefPaste(event) {
        const items = (event.clipboardData && event.clipboardData.items) || []
        const files = []
        for (const item of items) {
          if (item.kind === 'file' && /^image\//i.test(item.type || '')) {
            const file = item.getAsFile()
            if (file) files.push(file)
          }
        }
        if (files.length === 0) return
        event.preventDefault()
        files.slice(0, REFERENCES_MAX).forEach((file) => addReference(file))
      }

      function onRefDrop(event) {
        event.preventDefault()
        setDragOver(false)
        const list = event.dataTransfer && event.dataTransfer.files ? Array.from(event.dataTransfer.files) : []
        list.slice(0, REFERENCES_MAX).forEach((file) => addReference(file))
      }

      async function useGenerated(image) {
        try {
          const response = await fetch(image.url, { credentials: 'same-origin', cache: 'no-store' })
          if (!response.ok) throw new Error(t('读不到这张图。', 'Could not read that image.'))
          await addReference(await response.blob())
          setRefMenuOpen(false)
        } catch (error) {
          setRefError(error && error.message ? error.message : String(error))
        }
      }

      async function openFolder() {
        try {
          const response = await fetch(API + 'open-folder', { method: 'POST', credentials: 'same-origin' })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload || !payload.ok) {
            throw new Error((payload && payload.error && payload.error.message) || `HTTP ${response.status}`)
          }
          setFolderNote(t('已在资源管理器打开', 'Opened in file manager'))
        } catch {
          setFolderNote(t('打不开文件夹', 'Cannot open the folder'))
        }
        setTimeout(() => setFolderNote(''), 1800)
      }

      async function toggleFavorite(image) {
        const next = !image.favorite
        setImages((list) => list.map((item) => (item.id === image.id ? { ...item, favorite: next } : item)))
        try {
          const response = await fetch(API + 'favorite', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: image.id, favorite: next }),
          })
          if (!response.ok) throw new Error()
        } catch {
          setImages((list) => list.map((item) => (item.id === image.id ? { ...item, favorite: !next } : item)))
          setError({ title: t('收藏没保存成功', 'Could not save the favorite'), hint: t('稍后再点一次试试。', 'Try again in a moment.') })
        }
      }

      async function createAlbum() {
        const name = albumName.trim()
        if (!name || creatingAlbum) return
        setCreatingAlbum(true)
        try {
          const response = await fetch(API + 'albums', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload || !payload.ok) {
            throw new Error((payload && payload.error && payload.error.message) || `HTTP ${response.status}`)
          }
          setAlbumName('')
          await loadAlbums()
          if (payload.album && payload.album.id) setAlbumId(payload.album.id)
        } catch (error) {
          setError({ title: t('建图集失败', 'Could not create the album'), hint: error && error.message ? error.message : '' })
        } finally {
          setCreatingAlbum(false)
        }
      }


      async function commitRename() {
        const name = renameName.trim()
        if (!name || !currentAlbum || renameBusy) return
        setRenameBusy(true)
        try {
          const response = await fetch(API + 'albums/rename', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ albumId: currentAlbum.id, name }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload || !payload.ok) {
            throw new Error((payload && payload.error && payload.error.message) || `HTTP ${response.status}`)
          }
          await loadAlbums()
          setRenaming(false)
        } catch (error) {
          setError({ title: t('改名失败', 'Rename failed'), hint: error && error.message ? error.message : '' })
        } finally {
          setRenameBusy(false)
        }
      }

      async function removeAlbum() {
        if (!currentAlbum || deletingAlbum) return
        setDeletingAlbum(true)
        try {
          const response = await fetch(API + 'albums/delete', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ albumId: currentAlbum.id }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload || !payload.ok) {
            throw new Error((payload && payload.error && payload.error.message) || `HTTP ${response.status}`)
          }
          await loadAlbums()
          await loadHistory()
          setAlbumId('')
          setAlbumEditing(false)
          setConfirmDelete(false)
        } catch (error) {
          setError({ title: t('删除图集失败', 'Could not delete the album'), hint: error && error.message ? error.message : '' })
        } finally {
          setDeletingAlbum(false)
        }
      }

      function startAlbumEdit(album) {
        if (!album) return
        setDraftIds(images.filter((image) => (image.albums || []).indexOf(album.id) >= 0).map((image) => image.id))
        setAlbumEditing(true)
      }

      function toggleDraft(id) {
        setDraftIds((list) => (list.indexOf(id) >= 0 ? list.filter((item) => item !== id) : [...list, id]))
      }

      async function saveAlbum() {
        if (!albumId || savingAlbum) return
        setSavingAlbum(true)
        try {
          const response = await fetch(API + 'albums/images', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ albumId, ids: draftIds }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload || !payload.ok) {
            throw new Error((payload && payload.error && payload.error.message) || `HTTP ${response.status}`)
          }
          await loadHistory()
          await loadAlbums()
          setAlbumEditing(false)
        } catch (error) {
          setError({ title: t('保存图集失败', 'Could not save the album'), hint: error && error.message ? error.message : '' })
        } finally {
          setSavingAlbum(false)
        }
      }

      useEffect(() => {
        if (!menuFor) return
        const close = () => {
          setMenuFor('')
          setMenuAlbums(false)
        }
        const onDown = (event) => {
          const node = event.target
          if (node && node.closest && (node.closest('.h3-tile-menu') || node.closest('.h3-tile-gear'))) return
          close()
        }
        const onKey = (event) => {
          if (event.key === 'Escape') close()
        }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDown)
          document.removeEventListener('keydown', onKey)
        }
      }, [menuFor])

      function openTileMenu(id) {
        setMenuFor((current) => (current === id ? '' : id))
        setMenuAlbums(false)
        setConfirmImage('')
      }

      function flash(note) {
        setTileNote(note)
        setTimeout(() => setTileNote(''), 1800)
      }

      function findComposer() {
        const nodes = Array.from(document.querySelectorAll('[contenteditable="true"], textarea'))
        const visible = nodes.filter((node) => {
          if (rootRef.current && rootRef.current.contains(node)) return false
          return typeof node.getClientRects === 'function' && node.getClientRects().length > 0
        })
        const editable = visible.filter((node) => node.isContentEditable)
        return editable[0] || visible[visible.length - 1] || null
      }

      async function insertIntoConversation(image) {
        setMenuFor('')
        setMenuAlbums(false)
        try {
          const response = await fetch(image.url, { credentials: 'same-origin' })
          if (!response.ok) throw new Error('fetch')
          const blob = await response.blob()
          const file = new File([blob], image.id || 'image.png', { type: blob.type || 'image/png' })
          const data = new DataTransfer()
          data.items.add(file)
          const target = findComposer()
          if (!target) throw new Error('no-composer')
          target.focus()
          target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
          flash(t('已插入对话框，检查一下输入框里有没有这张图', 'Pasted into the composer'))
        } catch {
          setError({
            title: t('没能插进对话', 'Could not insert into the conversation'),
            hint: t('可以先用图块右上角复制，再在输入框里 Ctrl+V。', 'Copy the image first, then paste it into the composer.'),
          })
        }
      }

      function reuseTask(image) {
        setMenuFor('')
        setMenuAlbums(false)
        setPrompt(image.prompt || '')
        if (image.model) {
          const index = MODELS.findIndex((item) => item.id === image.model)
          if (index >= 0) setModelIndex(index)
        }
        if (image.aspect_ratio) setRatio(image.aspect_ratio)
        if (image.area) setArea(image.area)
        if (textRef.current) textRef.current.focus()
        flash(t('已填回这条的提示词和参数，改完直接生成', 'Prompt and settings restored'))
      }

      function togglePick(id) {
        setPickIds((list) => (list.indexOf(id) >= 0 ? list.filter((item) => item !== id) : [...list, id]))
      }

      function stopPicking() {
        setPicking(false)
        setPickIds([])
        setConfirmBatch(false)
      }

      async function deletePicked() {
        if (pickIds.length === 0) return
        try {
          const response = await fetch(API + 'images/delete-batch', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: pickIds }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload || !payload.ok) {
            throw new Error((payload && payload.error && payload.error.message) || `HTTP ${response.status}`)
          }
          setViewer((current) => (current && pickIds.indexOf(current.id) >= 0 ? null : current))
          stopPicking()
          await loadHistory()
          await loadAlbums()
          flash(t('已删除选中的图片', 'Selected images deleted'))
        } catch (error) {
          setError({ title: t('批量删除失败', 'Could not delete the images'), hint: error && error.message ? error.message : '' })
        }
      }

      async function deleteImage(image) {
        setMenuFor('')
        setConfirmImage('')
        try {
          const response = await fetch(API + 'images/delete', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: image.id }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload || !payload.ok) {
            throw new Error((payload && payload.error && payload.error.message) || `HTTP ${response.status}`)
          }
          setViewer((current) => (current && current.id === image.id ? null : current))
          await loadHistory()
          await loadAlbums()
          flash(t('图片已删除', 'Image deleted'))
        } catch (error) {
          setError({ title: t('删除图片失败', 'Could not delete the image'), hint: error && error.message ? error.message : '' })
        }
      }

      async function assignAlbum(image, albumId) {
        setMenuFor('')
        setMenuAlbums(false)
        const target = albums.find((item) => item.id === albumId)
        try {
          const response = await fetch(API + 'albums/assign', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imageId: image.id, albumId }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload || !payload.ok) {
            throw new Error((payload && payload.error && payload.error.message) || `HTTP ${response.status}`)
          }
          await loadHistory()
          await loadAlbums()
          flash(
            target
              ? t(`已移动到《${target.name}》`, `Moved to "${target.name}"`)
              : t('已移动到图集', 'Moved to the album'),
          )
        } catch (error) {
          setError({
            title: t('移动到图集失败', 'Could not move to the album'),
            hint: error && error.message ? error.message : '',
          })
        }
      }

      const favorites = images.filter((image) => image.favorite)
      const currentAlbum = albumId ? albums.find((item) => item.id === albumId) : null
      const inAlbum = currentAlbum
        ? images.filter((image) => (image.albums || []).indexOf(currentAlbum.id) >= 0)
        : []

      function renderTile(image) {
        const dims = image.width && image.height ? `${image.width}×${image.height}` : ''
        const pickMode = albumEditing || picking
        const picked = albumEditing ? draftIds.indexOf(image.id) >= 0 : pickIds.indexOf(image.id) >= 0
        if (pickMode) {
          return h(
            'div',
            { key: image.id, className: 'h3-tile' + (picked ? ' is-picked' : '') },
            h(
              'button',
              {
                type: 'button',
                className: 'h3-tile-pick',
                'aria-pressed': picked ? 'true' : 'false',
                title: picked ? t('取消选择', 'Unselect') : t('选中', 'Select'),
                onClick: () => (albumEditing ? toggleDraft(image.id) : togglePick(image.id)),
              },
              h('img', { src: image.url, alt: image.prompt || t('生成的图片', 'Generated image'), loading: 'lazy' }),
              h(
                'span',
                { className: 'h3-pick-dot' + (picked ? ' is-on' : '') },
                picked ? h(Icon, { size: 12 }, h('path', { d: 'M5 12.5l4.5 4.5L19 6.5' })) : null,
              ),
            ),
            dims ? h('span', { className: 'h3-tile-cap' }, dims) : null,
          )
        }
        return h(
          'div',
          { key: image.id, className: 'h3-tile' },
          h(
            'button',
            {
              type: 'button',
              className: 'h3-tile-open',
              title: image.prompt || t('查看大图', 'Open image'),
              onClick: () => setViewer(image),
            },
            h('img', { src: image.url, alt: image.prompt || t('生成的图片', 'Generated image'), loading: 'lazy' }),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'h3-tile-star' + (image.favorite ? ' is-on' : ''),
              title: image.favorite ? t('取消收藏', 'Remove from favorites') : t('收藏', 'Add to favorites'),
              'aria-label': image.favorite ? t('取消收藏', 'Remove from favorites') : t('收藏', 'Add to favorites'),
              'aria-pressed': image.favorite ? 'true' : 'false',
              onClick: () => toggleFavorite(image),
            },
            h(Icon, { size: 12 }, h('path', { d: 'M12 4.6l2.3 4.7 5.2.7-3.8 3.6.9 5.1-4.6-2.4-4.6 2.4.9-5.1L4.5 10l5.2-.7z' })),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'h3-tile-copy' + (copiedTile === image.id ? ' is-done' : ''),
              title: t('复制这张图', 'Copy this image'),
              'aria-label': t('复制这张图', 'Copy this image'),
              onClick: () => copyTile(image),
            },
            copiedTile === image.id
              ? h(Icon, { size: 12 }, h('path', { d: 'M5 12.5l4.5 4.5L19 6.5' }))
              : h(
                  Icon,
                  { size: 12 },
                  h('rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }),
                  h('path', { d: 'M5.4 14.6V5.6a2.2 2.2 0 0 1 2.2-2.2h9' }),
                ),
          ),
          dims ? h('span', { className: 'h3-tile-cap' }, dims) : null,
          h(
            'button',
            {
              type: 'button',
              className: 'h3-tile-gear',
              title: t('更多操作', 'More actions'),
              'aria-label': t('更多操作', 'More actions'),
              'aria-expanded': menuFor === image.id ? 'true' : 'false',
              onClick: () => openTileMenu(image.id),
            },
            h(
              Icon,
              null,
              h('circle', { cx: 12, cy: 12, r: 3 }),
              h('path', {
                d:
                  'M19.1 14.5a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5v.2a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1h.2a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z',
              }),
            ),
          ),
          menuFor === image.id
            ? h(
                'div',
                { className: 'h3-tile-menu' },
                menuAlbums
                  ? [
                      h(
                        'button',
                        { key: 'back', type: 'button', onClick: () => setMenuAlbums(false) },
                        h(Icon, { size: 12 }, h('path', { d: 'M14.5 6.5L9 12l5.5 5.5' })),
                        t('返回', 'Back'),
                      ),
                      h('div', { key: 'sep', className: 'h3-menu-sep' }),
                      albums.length === 0
                        ? h(
                            'div',
                            { key: 'empty', className: 'h3-menu-empty' },
                            t('还没有图集，去「我的图集」建一个', 'No albums yet — create one in the Albums tab'),
                          )
                        : albums.map((album) =>
                            h(
                              'button',
                              { key: album.id, type: 'button', onClick: () => assignAlbum(image, album.id) },
                              h(
                                Icon,
                                { size: 12 },
                                h('path', { d: 'M3.6 7.6a2 2 0 0 1 2-2h3.5l1.9 2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.6a2 2 0 0 1-2-2z' }),
                              ),
                              album.name,
                            ),
                          ),
                    ]
                  : [
                      h(
                        'button',
                        { key: 'image', type: 'button', onClick: () => insertIntoConversation(image) },
                        h(
                          Icon,
                          { size: 12 },
                          h('rect', { x: 3.4, y: 5, width: 17.2, height: 14, rx: 2.6 }),
                          h('circle', { cx: 8.6, cy: 10.2, r: 1.5 }),
                          h('path', { d: 'M4.4 16.6l3.9-3.6a2 2 0 0 1 2.7 0l4.4 4' }),
                        ),
                        t('插入图片', 'Insert image'),
                      ),
                      h(
                        'button',
                        { key: 'task', type: 'button', onClick: () => reuseTask(image) },
                        h(
                          Icon,
                          { size: 12 },
                          h('rect', { x: 3.6, y: 4.4, width: 16.8, height: 15.2, rx: 2.4 }),
                          h('path', { d: 'M7.8 12.2l2.6 2.6 5.4-5.4' }),
                        ),
                        t('插入任务', 'Reuse as task'),
                      ),
                      h(
                        'button',
                        { key: 'album', type: 'button', onClick: () => setMenuAlbums(true) },
                        h(
                          Icon,
                          { size: 12 },
                          h('path', { d: 'M3.6 7.6a2 2 0 0 1 2-2h3.5l1.9 2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.6a2 2 0 0 1-2-2z' }),
                        ),
                        t('指定图集', 'Assign album'),
                      ),
                      h('div', { key: 'sep', className: 'h3-menu-sep' }),
                      confirmImage === image.id
                        ? [
                            h(
                              'button',
                              {
                                key: 'confirm',
                                type: 'button',
                                className: 'is-danger',
                                onClick: () => deleteImage(image),
                              },
                              h(Icon, { size: 12 }, h('path', { d: 'M4.6 7h14.8M9.6 7V5.4A1.4 1.4 0 0 1 11 4h2a1.4 1.4 0 0 1 1.4 1.4V7' }), h('path', { d: 'M6.6 7l.85 12.1a1.6 1.6 0 0 0 1.6 1.5h5.9a1.6 1.6 0 0 0 1.6-1.5L17.4 7' })),
                              t('确认删除这张图', 'Delete this image'),
                            ),
                            h(
                              'button',
                              { key: 'cancel', type: 'button', onClick: () => setConfirmImage('') },
                              t('取消', 'Cancel'),
                            ),
                          ]
                        : h(
                            'button',
                            {
                              key: 'delete',
                              type: 'button',
                              className: 'is-danger',
                              onClick: () => setConfirmImage(image.id),
                            },
                            h(Icon, { size: 12 }, h('path', { d: 'M4.6 7h14.8M9.6 7V5.4A1.4 1.4 0 0 1 11 4h2a1.4 1.4 0 0 1 1.4 1.4V7' }), h('path', { d: 'M6.6 7l.85 12.1a1.6 1.6 0 0 0 1.6 1.5h5.9a1.6 1.6 0 0 0 1.6-1.5L17.4 7' })),
                            t('删除图片', 'Delete image'),
                          ),
                    ],
              )
            : null,
        )
      }

      function renderEmpty(title, hint) {
        return h(
          'div',
          { className: 'h3-body-empty' },
          h(
            Icon,
            { size: 22 },
            h('rect', { x: 3.4, y: 5, width: 17.2, height: 14, rx: 2.6 }),
            h('circle', { cx: 8.6, cy: 10.2, r: 1.5 }),
            h('path', { d: 'M4.4 16.6l3.9-3.6a2 2 0 0 1 2.7 0l4.4 4M14.4 15.2l1.7-1.5a2 2 0 0 1 2.7 0l1.1 1' }),
          ),
          h('p', { className: 'h3-empty-t' }, title),
          hint ? h('p', { className: 'h3-empty-s' }, hint) : null,
        )
      }

      function renderGrid(list, title, hint) {
        if (list.length === 0) return renderEmpty(title, hint)
        return h('div', { className: 'h3-grid' }, list.slice(0, HISTORY_LIMIT).map(renderTile))
      }

      function toggleAlbum(id) {
        setAlbumId((current) => (current === id ? '' : id))
        setAlbumEditing(false)
        setRenaming(false)
        setConfirmDelete(false)
        setAlbumMenuFor('')
        setDraftIds([])
      }

      function renderAlbums() {
        return h(
          'div',
          { className: 'h3-albums' },
          albums.length === 0
            ? h(
                'p',
                { className: 'h3-empty-line' },
                t('还没有图集：起个名字，下面就能建。', 'No albums yet — name one below to create it.'),
              )
            : null,
          albums.map((album) => {
            const open = albumId === album.id
            const list = images.filter((image) => (image.albums || []).indexOf(album.id) >= 0)
            return h(
              'div',
              { key: album.id, className: 'h3-album-card' + (open ? ' is-open' : '') },
              h(
                'div',
                { className: 'h3-album-row' },
                open && renaming
                  ? h('input', {
                      className: 'h3-input h3-input--inline',
                      value: renameName,
                      maxLength: 24,
                      autoFocus: true,
                      onChange: (event) => setRenameName(event.target.value),
                      onKeyDown: (event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          commitRename()
                        }
                        if (event.key === 'Escape') setRenaming(false)
                      },
                    })
                  : h(
                      'button',
                      {
                        type: 'button',
                        className: 'h3-album-toggle',
                        'aria-expanded': open ? 'true' : 'false',
                        title: album.folder,
                        onClick: () => toggleAlbum(album.id),
                      },
                      h(Icon, { size: 12 }, h('path', { d: 'M9.5 6.5L15 12l-5.5 5.5' })),
                      h('span', { className: 'h3-album-name' }, album.name),
                      h('span', { className: 'h3-album-count' }, t(`${album.count} 张`, `${album.count}`)),
                    ),
                open && renaming
                  ? [
                      h(
                        'button',
                        { key: 'cancel', type: 'button', className: 'h3-btn h3-btn--ghost', onClick: () => setRenaming(false) },
                        t('取消', 'Cancel'),
                      ),
                      h(
                        'button',
                        {
                          key: 'save',
                          type: 'button',
                          className: 'h3-btn',
                          disabled: renameBusy || !renameName.trim(),
                          onClick: commitRename,
                        },
                        renameBusy ? t('保存中…', 'Saving…') : t('保存', 'Save'),
                      ),
                    ]
                  : open && albumEditing
                    ? [
                        h(
                          'button',
                          { key: 'cancel', type: 'button', className: 'h3-btn h3-btn--ghost', onClick: () => setAlbumEditing(false) },
                          t('取消', 'Cancel'),
                        ),
                        h(
                          'button',
                          { key: 'save', type: 'button', className: 'h3-btn', disabled: savingAlbum, onClick: saveAlbum },
                          savingAlbum ? t('保存中…', 'Saving…') : t('保存', 'Save'),
                        ),
                      ]
                    : [
                        h(
                          'button',
                          {
                            key: 'more',
                            type: 'button',
                            className: 'h3-album-more',
                            title: t('图集操作', 'Album actions'),
                            'aria-label': t('图集操作', 'Album actions'),
                            'aria-expanded': albumMenuFor === album.id ? 'true' : 'false',
                            onClick: () => setAlbumMenuFor((current) => (current === album.id ? '' : album.id)),
                          },
                          h(
                            Icon,
                            { size: 12 },
                            h('circle', { cx: 5, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }),
                            h('circle', { cx: 12, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }),
                            h('circle', { cx: 19, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }),
                          ),
                        ),
                        albumMenuFor === album.id
                          ? h(
                              'div',
                              { key: 'menu', className: 'h3-album-menu' },
                              h(
                                'button',
                                {
                                  type: 'button',
                                  onClick: () => {
                                    setAlbumMenuFor('')
                                    setConfirmDelete(false)
                                    setAlbumId(album.id)
                                    setAlbumEditing(false)
                                    setRenameName(album.name)
                                    setRenaming(true)
                                  },
                                },
                                t('重命名图集', 'Rename album'),
                              ),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'is-danger',
                                  onClick: () => {
                                    setAlbumMenuFor('')
                                    setAlbumId(album.id)
                                    setAlbumEditing(false)
                                    setConfirmDelete(true)
                                  },
                                },
                                t('删除图集', 'Delete album'),
                              ),
                            )
                          : null,
                      ],
              ),
              open && confirmDelete
                ? h(
                    'div',
                    { className: 'h3-album-confirm' },
                    h(
                      'p',
                      { className: 'h3-album-tip' },
                      t(
                        `删除图集《${album.name}》？文件夹里的副本会一起删掉，原图不受影响。`,
                        `Delete "${album.name}"? Its copies in the folder are removed too; the originals stay.`,
                      ),
                    ),
                    h(
                      'div',
                      { className: 'h3-album-new' },
                      h(
                        'button',
                        { type: 'button', className: 'h3-btn h3-btn--ghost', onClick: () => setConfirmDelete(false) },
                        t('取消', 'Cancel'),
                      ),
                      h(
                        'button',
                        { type: 'button', className: 'h3-btn h3-btn--danger', disabled: deletingAlbum, onClick: removeAlbum },
                        deletingAlbum ? t('删除中…', 'Deleting…') : t('删除', 'Delete'),
                      ),
                    ),
                  )
                : null,
              open
                ? h(
                    'div',
                    { className: 'h3-album-body' },
                    h(
                      'p',
                      { className: 'h3-album-tip' },
                      albumEditing
                        ? t('点图选中要放进这个图集的图，然后点保存。', 'Tap the images to keep in this album, then Save.')
                        : t('图片同时复制到文件夹：', 'Also copied to: ') + album.folder,
                    ),
                    albumEditing
                      ? renderGrid(
                          images,
                          t('还没有生成过图片', 'No images yet'),
                          t('先去「创作记录」生成几张。', 'Generate a few first.'),
                        )
                      : [
                          renderGrid(
                            list,
                            t('这个图集还没有图', 'This album is empty'),
                            t('点下面的「选择图片」把记录里的图放进来。', 'Use "Pick images" below to add some.'),
                          ),
                          h(
                            'button',
                            {
                              key: 'pick',
                              type: 'button',
                              className: 'h3-btn h3-btn--ghost h3-album-pick',
                              onClick: () => startAlbumEdit(album),
                            },
                            t('选择图片', 'Pick images'),
                          ),
                        ],
                  )
                : null,
            )
          }),
          h(
            'div',
            { className: 'h3-album-new' },
            h('input', {
              className: 'h3-input',
              value: albumName,
              placeholder: t('新图集名字', 'New album name'),
              maxLength: 24,
              onChange: (event) => setAlbumName(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  createAlbum()
                }
              },
            }),
            h(
              'button',
              { type: 'button', className: 'h3-btn', disabled: !albumName.trim() || creatingAlbum, onClick: createAlbum },
              t('新建', 'Create'),
            ),
          ),
        )
      }
      return h(
        'div',
        {
          className: 'h3-pane',
          onPaste: onRefPaste,
          ref: rootRef,
        },
        h('style', { key: 'h3-style' }, CSS),
        h(
          'div',
          { className: 'h3-body' },
          // model
          h(
            'section',
            { className: 'h3-card h3-model' },
            h('div', { className: 'h3-thumb' },
              h('img', { src: BRAND_URL, alt: 'MiniMax', draggable: false })),
            h(
              'div',
              { className: 'h3-model-txt' },
              h('div', { className: 'h3-model-name' }, model.name),
              h('div', { className: 'h3-model-sub' }, model.sub),
              h('div', { className: 'h3-model-id' }, 'by: ' + model.id.toLowerCase()),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'h3-switch',
                title: t('在标准模型和高速模型之间切换', 'Switch between the standard and highspeed model'),
                onClick: () => setModelIndex((index) => (index + 1) % MODELS.length),
              },
              t('切换', 'Switch'),
              h(Icon, { size: 12 }, h('path', { d: 'M6.5 9.5l5.5 5.5 5.5-5.5' })),
            ),
          ),
          // connection / key warnings
          !connected
            ? h(
                'section',
                { className: 'h3-warn' },
                h(
                  'div',
                  { className: 'h3-warn-h' },
                  h(Icon, { size: 14 }, h('path', { d: 'M12 4.6l8.1 14.2H3.9z' }), h('path', { d: 'M12 10v4.2' }), h('path', { d: 'M12 16.9h.01' })),
                  t('还没有连上生图服务', 'The image service is not reachable'),
                ),
                h(
                  'p',
                  null,
                  t(
                    '确认插件已启用，然后切到别的标签再切回来；重启一次也能恢复。',
                    'Make sure the plugin is enabled, then switch tabs and back; a restart also fixes it.',
                  ),
                ),
              )
            : null,
          connected && status && status.ok && !ready
            ? h(
                'section',
                { className: 'h3-warn' },
                h(
                  'div',
                  { className: 'h3-warn-h' },
                  h(Icon, { size: 14 }, h('path', { d: 'M12 4.6l8.1 14.2H3.9z' }), h('path', { d: 'M12 10v4.2' }), h('path', { d: 'M12 16.9h.01' })),
                  t('还没有配置 MiniMax API Key', 'No MiniMax API key yet'),
                ),
                h(
                  'p',
                  null,
                  t('在插件配置里填 ', 'Set '),
                  h('code', null, 'apiKey'),
                  t('，或设置环境变量 ', ', or set the environment variable '),
                  h('code', null, 'MINIMAX_API_KEY'),
                  t('；也可以直接让助手帮你改。配好后切一下标签就会重新连接。', '. You can also ask the assistant to change it; switching tabs reconnects.'),
                ),
              )
            : null,
          // prompt
          h(
            'section',
            { className: 'h3-card h3-prompt' },
            h(
              'div',
              { className: 'h3-p-head' },
              h('span', { className: 'h3-label' }, t('文本提示词', 'Prompt')),
              h(
                'div',
                { className: 'h3-tools', ref: menuRef },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'h3-tool',
                    title: recentPrompts.length ? t('历史提示词', 'Recent prompts') : t('还没有历史提示词', 'No recent prompts yet'),
                    'aria-label': t('历史提示词', 'Recent prompts'),
                    disabled: recentPrompts.length === 0,
                    onClick: () => setHistoryOpen((open) => !open),
                  },
                  h(Icon, null, h('circle', { cx: 12, cy: 12, r: 8.4 }), h('path', { d: 'M12 7.4V12l3.2 1.9' })),
                ),
                h(
                  'button',
                  { type: 'button', className: 'h3-tool', title: t('粘贴', 'Paste'), 'aria-label': t('粘贴', 'Paste'), onClick: paste },
                  h(
                    Icon,
                    null,
                    h('rect', { x: 6, y: 4.8, width: 12, height: 15.6, rx: 2 }),
                    h('path', { d: 'M9.4 4.8V3.4h5.2v1.4' }),
                    h('path', { d: 'M9.4 10h5.2M9.4 13.6h5.2' }),
                  ),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'h3-tool',
                    title: t('清空', 'Clear'),
                    'aria-label': t('清空', 'Clear'),
                    disabled: !prompt,
                    onClick: () => setPrompt(''),
                  },
                  h(
                    Icon,
                    null,
                    h('path', { d: 'M4.6 7h14.8M9.6 7V5.4A1.4 1.4 0 0 1 11 4h2a1.4 1.4 0 0 1 1.4 1.4V7' }),
                    h('path', { d: 'M6.6 7l.85 12.1a1.6 1.6 0 0 0 1.6 1.5h5.9a1.6 1.6 0 0 0 1.6-1.5L17.4 7' }),
                    h('path', { d: 'M10.4 11v5.6M13.6 11v5.6' }),
                  ),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'h3-tool',
                    title: expanded ? t('收起编辑', 'Collapse') : t('展开编辑', 'Expand'),
                    'aria-label': expanded ? t('收起编辑', 'Collapse') : t('展开编辑', 'Expand'),
                    onClick: () => setExpanded((value) => !value),
                  },
                  h(
                    Icon,
                    null,
                    expanded
                      ? h('path', { d: 'M9.5 14.5h-5v-5M14.5 14.5h5v-5M9.5 9.5h-5v5M14.5 9.5h5v5' })
                      : h('path', { d: 'M9.5 4.5H4.5v5M14.5 4.5h5v5M9.5 19.5H4.5v-5M14.5 19.5h5v-5' }),
                  ),
                ),
                historyOpen && recentPrompts.length
                  ? h(
                      'div',
                      { className: 'h3-menu' },
                      h('div', { className: 'h3-menu-h' }, t('最近用过的提示词', 'Recent prompts')),
                      recentPrompts.map((text) =>
                        h(
                          'button',
                          {
                            key: text,
                            type: 'button',
                            className: 'h3-menu-item',
                            title: text,
                            onClick: () => {
                              setPrompt(text)
                              setHistoryOpen(false)
                              if (textRef.current) textRef.current.focus()
                            },
                          },
                          text,
                        ),
                      ),
                    )
                  : null,
              ),
            ),
            h(
              'div',
              { className: 'h3-editor' },
              h('textarea', {
                ref: textRef,
                className: 'h3-ed',
                value: prompt,
                rows: expanded ? 8 : 3,
                style: expanded ? { minHeight: 170 } : undefined,
                placeholder: t(
                  '描述你想生成的画面：主体、构图、光线、色调、风格…',
                  'Describe the picture: subject, composition, light, palette, style…',
                ),
                onChange: (event) => setPrompt(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault()
                    generate()
                  }
                },
              }),
            ),
            h(
              'div',
              { className: 'h3-p-foot' },
              h('span', { className: 'h3-count' }, `${prompt.trim().length} ` + t('字', 'chars')),
              h(
                'svg',
                { className: 'h3-grip', viewBox: '0 0 24 24', 'aria-hidden': 'true' },
                h('path', { d: 'M20 10l-10 10M20 14.5l-5.5 5.5M20 19l-1 1' }),
              ),
            ),
          ),
          // reference image
          h(
            'section',
            { className: 'h3-card h3-ref' },
            h(
              'div',
              { className: 'h3-ref-head', ref: refMenuRef },
              h('span', { className: 'h3-label' }, t('上传参考图', 'Reference image')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'h3-info',
                  title: t(
                    '参考图只影响构图和风格，不会改变你的提示词；带参考图时走改图接口。',
                    'A reference only steers composition and style; with one set the request goes to the image edit endpoint.',
                  ),
                  'aria-label': t('参考图说明', 'About reference images'),
                },
                h(
                  Icon,
                  { size: 12 },
                  h('circle', { cx: 12, cy: 12, r: 8.4 }),
                  h('path', { d: 'M12 11.2v5' }),
                  h('path', { d: 'M12 7.9h.01' }),
                ),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'h3-link',
                  disabled: images.length === 0,
                  title: images.length
                    ? t('从最近生成的图里挑一张当参考图', 'Pick one of your recent images')
                    : t('还没有生成过图片', 'No generated images yet'),
                  onClick: () => setRefMenuOpen((open) => !open),
                },
                h(
                  Icon,
                  { size: 12 },
                  h('rect', { x: 3.6, y: 3.6, width: 12, height: 12, rx: 2.4 }),
                  h('path', { d: 'M8.4 20.4h9.6a2.4 2.4 0 0 0 2.4-2.4V8.4' }),
                ),
                t('素材库', 'Library'),
              ),
              refMenuOpen && images.length > 0
                ? h(
                    'div',
                    { className: 'h3-ref-menu' },
                    h('div', { className: 'h3-ref-menu-h' }, t('最近的图，点一张做参考图', 'Recent images — pick one')),
                    h(
                      'div',
                      { className: 'h3-ref-menu-grid' },
                      images.slice(0, 6).map((image) =>
                        h(
                          'button',
                          {
                            key: image.id,
                            type: 'button',
                            className: 'h3-ref-menu-tile',
                            title: image.prompt || '',
                            onClick: () => useGenerated(image),
                          },
                          h('img', { src: image.url, alt: image.prompt || t('生成的图片', 'Generated image') }),
                        ),
                      ),
                    ),
                  )
                : null,
            ),
            h(
              'div',
              { className: 'h3-ref-body' },
              references.map((item, index) =>
                h(
                  'div',
                  { key: 'ref-' + index, className: 'h3-ref-filled' },
                  h('img', { src: item.url, alt: t(`参考图 ${index + 1}`, `Reference ${index + 1}`) }),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'h3-ref-btn h3-ref-btn--copy',
                      title: t('复制这张参考图', 'Copy this reference'),
                      'aria-label': t('复制这张参考图', 'Copy this reference'),
                      onClick: () => copyReference(index),
                    },
                    h(
                      Icon,
                      { size: 12 },
                      h('rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }),
                      h('path', { d: 'M5.4 14.6V5.6a2.2 2.2 0 0 1 2.2-2.2h9' }),
                    ),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'h3-ref-btn h3-ref-btn--del',
                      title: t('移除这张参考图', 'Remove this reference'),
                      'aria-label': t('移除这张参考图', 'Remove this reference'),
                      onClick: () => removeReference(index),
                    },
                    h(
                      Icon,
                      { size: 12 },
                      h('path', { d: 'M4.6 7h14.8M9.6 7V5.4A1.4 1.4 0 0 1 11 4h2a1.4 1.4 0 0 1 1.4 1.4V7' }),
                      h('path', { d: 'M6.6 7l.85 12.1a1.6 1.6 0 0 0 1.6 1.5h5.9a1.6 1.6 0 0 0 1.6-1.5L17.4 7' }),
                    ),
                  ),
                ),
              ),
              h(
                'div',
                {
                  className:
                    'h3-drop' +
                    (dragOver ? ' h3-drop--over' : '') +
                    (references.length >= REFERENCES_MAX ? ' h3-drop--full' : ''),
                  onDragOver: (event) => {
                    event.preventDefault()
                    setDragOver(true)
                  },
                  onDragLeave: () => setDragOver(false),
                  onDrop: onRefDrop,
                },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'h3-drop-act',
                    title: t('再添加一张', 'Add another'),
                    'aria-label': t('再添加一张参考图', 'Add another reference'),
                    onClick: () => fileRef.current && fileRef.current.click(),
                  },
                  h(Icon, null, h('path', { d: 'M12 5v14M5 12h14' })),
                ),
                h('span', { className: 'h3-drop-sep', 'aria-hidden': 'true' }),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'h3-drop-act',
                    title: t('从剪贴板粘贴', 'Paste from clipboard'),
                    'aria-label': t('从剪贴板粘贴', 'Paste from clipboard'),
                    onClick: pasteReference,
                  },
                  h(
                    Icon,
                    null,
                    h('rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }),
                    h('path', { d: 'M5.4 14.6V5.6a2.2 2.2 0 0 1 2.2-2.2h9' }),
                  ),
                ),
              ),
              h(
                'div',
                { className: 'h3-ref-txt' },
                references.length
                  ? h(
                      'p',
                      null,
                      refNote ||
                        t(
                          `已选 ${references.length} 张参考图（最多 ${REFERENCES_MAX} 张）· 生成时会参考它们的构图和色调`,
                          `${references.length} reference image(s), up to ${REFERENCES_MAX}; the run follows their composition and palette`,
                        ),
                    )
                  : h('p', null, t('拖入图片，或从素材库选一张；也可以直接 Ctrl+V 粘贴', 'Drop an image, pick one from the library, or press Ctrl+V')),
              ),
              h('input', {
                ref: fileRef,
                type: 'file',
                accept: 'image/png,image/jpeg,image/webp',
                multiple: true,
                style: { display: 'none' },
                onChange: (event) => {
                  const files = event.target.files ? Array.from(event.target.files) : []
                  event.target.value = ''
                  files.slice(0, REFERENCES_MAX).forEach((file) => addReference(file))
                },
              }),
            ),
            refError ? h('p', { className: 'h3-ref-err' }, refError) : null,
          ),
          // ratio
          h(
            'section',
            { className: 'h3-card' },
            h('div', { className: 'h3-label' }, t('尺寸比例', 'Aspect ratio')),
            h(
              'div',
              { className: 'h3-segs h3-segs--r', role: 'group', 'aria-label': t('尺寸比例', 'Aspect ratio') },
              RATIOS.map(([value, label]) =>
                h(
                  'button',
                  {
                    key: value,
                    type: 'button',
                    className: 'h3-seg',
                    'aria-pressed': ratio === value ? 'true' : 'false',
                    onClick: () => setRatio(value),
                  },
                  value === 'auto' ? t('自动', 'Auto') : label,
                ),
              ),
            ),
          ),
          // quality + count
          h(
            'section',
            { className: 'h3-card' },
            h(
              'div',
              { className: 'h3-q-head' },
              h('span', { className: 'h3-label' }, t('清晰度', 'Size')),
              h(
                'div',
                { className: 'h3-num' },
                h('span', { className: 'h3-num-label' }, t('张数', 'Count')),
                h(
                  'div',
                  { className: 'h3-step' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'h3-step-btn',
                      'aria-label': t('减少张数', 'Fewer images'),
                      disabled: count <= 1,
                      onClick: () => setCount((value) => Math.max(1, value - 1)),
                    },
                    h(Icon, { size: 12 }, h('path', { d: 'M6 12h12' })),
                  ),
                  h('span', { className: 'h3-step-val' }, count),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'h3-step-btn',
                      'aria-label': t('增加张数', 'More images'),
                      disabled: count >= 4,
                      onClick: () => setCount((value) => Math.min(4, value + 1)),
                    },
                    h(Icon, { size: 12 }, h('path', { d: 'M12 6v12M6 12h12' })),
                  ),
                ),
              ),
            ),
            h(
              'div',
              { className: 'h3-segs h3-segs--3', role: 'group', 'aria-label': t('清晰度', 'Size') },
              AREAS.map((value) =>
                h(
                  'button',
                  {
                    key: value,
                    type: 'button',
                    className: 'h3-seg',
                    'aria-pressed': area === value ? 'true' : 'false',
                    onClick: () => setArea(value),
                  },
                  value,
                ),
              ),
            ),
            h(
              'p',
              { className: 'h3-hint' },
              h(Icon, { size: 12 }, h('circle', { cx: 12, cy: 12, r: 8.4 }), h('path', { d: 'M12 11.2v5' }), h('path', { d: 'M12 7.9h.01' })),
              t('2K 适合大多数用途；4K 更慢，也更费额度。', '2K suits most uses; 4K is slower and costs more.'),
            ),
          ),
          // recent / favorites / albums
          h(
            'section',
            { className: 'h3-card h3-recent' },
            h(
              'div',
              { className: 'h3-r-head' },
              h(
                'div',
                { className: 'h3-tabs', role: 'tablist', 'aria-label': t('图片分栏', 'Image tabs') },
                [
                  ['mine', t('创作记录', 'Created')],
                  ['favorites', t('我的收藏', 'Favorites')],
                  ['albums', t('我的图集', 'Albums')],
                ].map(([id, label]) =>
                  h(
                    'button',
                    {
                      key: id,
                      type: 'button',
                      role: 'tab',
                      className: 'h3-tab' + (tab === id ? ' is-on' : ''),
                      'aria-selected': tab === id ? 'true' : 'false',
                      onClick: () => {
                        setTab(id)
                        if (id !== 'albums') {
                          setAlbumId('')
                          setAlbumEditing(false)
                        }
                      },
                    },
                    label,
                  ),
                ),
              ),
              h(
                'div',
                { className: 'h3-r-right' },
                h(
                  'span',
                  { className: 'h3-r-meta' },
                  tab === 'favorites'
                    ? t(`共 ${favorites.length} 张`, `${favorites.length} images`)
                    : tab === 'albums'
                      ? t(`${albums.length} 个图集`, `${albums.length} albums`)
                      : busy
                        ? t(`生成中 · ${count} 张`, `Generating · ${count}`)
                        : images.length
                          ? t(`共 ${images.length} 张`, `${images.length} images`)
                          : t('还没有生成过', 'Nothing yet'),
                ),
                tab === 'mine' && images.length > 0
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'h3-pick-btn',
                        onClick: () => (picking ? stopPicking() : (setPicking(true), setConfirmBatch(false))),
                      },
                      picking ? t('退出', 'Exit') : t('选择', 'Select'),
                    )
                  : null,
              ),
            ),
            tab === 'mine'
              ? busy
                ? h(
                    'div',
                    { className: 'h3-grid' },
                    Array.from({ length: count }).map((_, index) =>
                      h(
                        'div',
                        { key: `sk-${index}`, className: 'h3-tile h3-tile--skel' },
                        h('span', { className: 'h3-skel-t' }, t('正在生成…', 'Rendering…')),
                      ),
                    ),
                  )
                : [
                    picking
                      ? h(
                          'div',
                          { key: 'bar', className: 'h3-pick-bar' },
                          h(
                            'span',
                            { className: 'h3-pick-count' },
                            confirmBatch
                              ? t(`删除这 ${pickIds.length} 张？删掉就找不回来了。`, `Delete ${pickIds.length} image(s)? This cannot be undone.`)
                              : t(`已选 ${pickIds.length} 张`, `${pickIds.length} selected`),
                          ),
                          confirmBatch
                            ? [
                                h(
                                  'button',
                                  {
                                    key: 'cancel',
                                    type: 'button',
                                    className: 'h3-btn h3-btn--ghost',
                                    onClick: () => setConfirmBatch(false),
                                  },
                                  t('取消', 'Cancel'),
                                ),
                                h(
                                  'button',
                                  {
                                    key: 'ok',
                                    type: 'button',
                                    className: 'h3-btn h3-btn--danger',
                                    onClick: deletePicked,
                                  },
                                  t('确认删除', 'Delete'),
                                ),
                              ]
                            : [
                                h(
                                  'button',
                                  { key: 'cancel', type: 'button', className: 'h3-btn h3-btn--ghost', onClick: stopPicking },
                                  t('取消', 'Cancel'),
                                ),
                                h(
                                  'button',
                                  {
                                    key: 'del',
                                    type: 'button',
                                    className: 'h3-btn h3-btn--danger',
                                    disabled: pickIds.length === 0,
                                    onClick: () => setConfirmBatch(true),
                                  },
                                  t('删除选中', 'Delete selected'),
                                ),
                              ],
                        )
                      : null,
                    tileNote ? h('p', { key: 'note', className: 'h3-album-tip' }, tileNote) : null,
                    renderGrid(
                      images,
                      t('还没有生成过图片', 'No images yet'),
                      t('生成的点开可以放大，也会存进上面的文件夹', 'Click a result to enlarge it; files are saved to the folder below'),
                    ),
                  ]
              : tab === 'favorites'
                ? renderGrid(
                    favorites,
                    t('还没有收藏的图', 'No favorites yet'),
                    t('点图块左上角的星标就能收藏。', 'Tap the star on a tile to favorite it.'),
                  )
                : renderAlbums(),
          ),
          error
            ? h('div', { className: 'h3-err' }, h('b', null, error.title), error.hint || null)
            : null,
        ),
        // footer
        h(
          'div',
          { className: 'h3-foot' },
          h(
            'div',
            { className: 'h3-foot-row' },
            ready
              ? h('span', { className: 'h3-ready' }, h('i', { className: 'h3-dot' }), t('已就绪', 'Ready'))
              : h('span', { className: 'h3-ready h3-ready--off' }, h('i', { className: 'h3-dot' }), t('等待 Key', 'Waiting for key')),
            h(
              'span',
              { className: 'h3-save' },
              h(
                Icon,
                { size: 12 },
                h('path', { d: 'M3.6 7.6a2 2 0 0 1 2-2h3.5l1.9 2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.6a2 2 0 0 1-2-2z' }),
              ),
              h(
                'span',
                { className: 'h3-path', title: status && status.outputDir ? status.outputDir : '' },
                folderNote || (status && status.outputDir ? status.outputDir : '—'),
              ),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'h3-open',
                title: t('在资源管理器中打开保存目录', 'Open the output folder'),
                'aria-label': t('在资源管理器中打开保存目录', 'Open the output folder'),
                onClick: openFolder,
              },
              h(
                Icon,
                { size: 12 },
                h('path', { d: 'M14 4.6h5.4V10' }),
                h('path', { d: 'M19.4 4.6l-7.6 7.6' }),
                h('path', { d: 'M18 14.4v4.2a1.4 1.4 0 0 1-1.4 1.4H5.4A1.4 1.4 0 0 1 4 18.6V7.4A1.4 1.4 0 0 1 5.4 6h4.2' }),
              ),
            ),
          ),
          h(
            'div',
            { className: 'h3-cta-row' },
            busy
              ? h(
                  'button',
                  { type: 'button', className: 'h3-cancel', onClick: cancel },
                  t('取消', 'Cancel'),
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'h3-cta',
                disabled: busy || !prompt.trim() || !ready,
                onClick: generate,
              },
              busy
                ? [
                    h('span', { key: 'spin', className: 'h3-spin' }),
                    h('span', { key: 'text' }, t(`生成中 ${elapsed}s`, `Generating ${elapsed}s`)),
                    h('span', { key: 'note', className: 'h3-cta-note' }, `${count} ` + t('张', 'img')),
                  ]
                : [
                    h(IconSparkle, { key: 'icon', size: 16 }),
                    h('span', { key: 'text' }, t('立即生成', 'Generate')),
                    h(
                      'span',
                      { key: 'note', className: 'h3-cta-note' },
                      ready ? t('约 12–20 秒', '~12–20s') : t('等待 Key', 'waiting'),
                    ),
                  ],
            ),
          ),
        ),
        viewer
          ? h(
              'div',
              { className: 'h3-light', onClick: () => setViewer(null), role: 'presentation' },
              h('img', { src: viewer.url, alt: viewer.prompt || '' }),
              h('span', { className: 'h3-light-cap' }, viewer.width && viewer.height ? `${viewer.width}×${viewer.height}` : ''),
              h(
                'a',
                { href: viewer.url, target: '_blank', rel: 'noreferrer', onClick: (event) => event.stopPropagation() },
                t('新窗口打开', 'Open in window'),
              ),
            )
          : null,
      )
    }

    function Chip() {
      return h(
        'div',
        { className: 'h3-dock' },
        h('style', { key: 'h3-style' }, CSS),
        h(
          'button',
          {
            type: 'button',
            className: 'h3-chip',
            title: t(
              '打开 / 关闭生图标签',
              'Open or close the image tab',
            ),
            onClick: () => togglePane(),
          },
          h(IconSparkle, { size: 13 }),
          h('span', null, t('生图', 'Image')),
        ),
      )
    }

    /* ----------------------------------------------------------------- apply */

    let sidebarRight = null
    let sidebarRightTabs = null
    let layoutService = null
    let ctxRef = null
    const ui = { paneEl: null, closeTab: null }

    function getLayout() {
      if (layoutService) return layoutService
      try {
        if (ctxRef && typeof ctxRef.get === 'function') layoutService = ctxRef.get('layout') || null
      } catch {}
      return layoutService
    }

    /** Is our tab body actually rendered (not behind a closed sidebar or another tab)? */
    function isPaneVisible() {
      const el = ui.paneEl
      if (!el || !el.isConnected) return false
      try {
        if (typeof el.checkVisibility === 'function') {
          return el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })
        }
      } catch {}
      return el.getClientRects().length > 0
    }

    /** Same button: show the pane, or hide the sidebar when it is already showing. */
    function togglePane() {
      try {
        if (isPaneVisible()) {
          // Preferred: close just this tab through its own action.
          if (typeof ui.closeTab === 'function') {
            try {
              ui.closeTab()
              return
            } catch (error) {
              try {
                console.warn('[dsh-h3-image] closing the tab failed, hiding the sidebar instead', error)
              } catch {}
            }
          }
          const layout = getLayout()
          if (layout && typeof layout.closeRightbar === 'function') {
            layout.closeRightbar()
            return
          }
          if (sidebarRight && typeof sidebarRight.closeTab === 'function') {
            sidebarRight.closeTab(TAB_KIND)
            return
          }
        }
        if (sidebarRight && typeof sidebarRight.openTab === 'function') sidebarRight.openTab(TAB_KIND)
      } catch (error) {
        try {
          console.warn('[dsh-h3-image] could not toggle the right sidebar', error)
        } catch {}
      }
    }

    return {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        sidebarRight = ctx.sidebarRight
        sidebarRightTabs = ctx.sidebarRightTabs
        ctxRef = ctx
        layoutService = ctx.get('layout')

        ctx.effect(() => {
          const locale = ctx.get('locale')
          if (!locale) {
            if (navigator && /^en/i.test(navigator.language || '')) bus.lang = 'en'
            return () => {}
          }
          const read = () => {
            try {
              const snapshot = locale.getSnapshot ? locale.getSnapshot() : locale.getLocale()
              const id = (snapshot && (snapshot.locale || snapshot.id)) || ''
              bus.lang = /^en/i.test(String(id)) ? 'en' : 'zh'
            } catch {
              /* locale is a nicety */
            }
          }
          read()
          const off = locale.subscribe ? locale.subscribe(read) : () => {}
          return () => {
            if (typeof off === 'function') off()
          }
        })

        ctx.effect(
          () =>
            sidebarRightTabs.register({
              id: TAB_ID,
              kind: TAB_KIND,
              title: () => t('生图', 'Image'),
              keepMounted: true,
            }),
          'dsh-h3-image: tab type',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('sidebar.right.pane.tab', () => {
              try {
                return ctx.slots.register(
                  {
                    name: 'sidebar.right.pane.tab',
                    key: TAB_ID,
                    inject: (sessionId) => ({ sessionId }),
                  },
                  (props) => h(CrashGuard, null, h(Pane, props)),
                )
              } catch (error) {
                try {
                  console.error('[dsh-h3-image] could not register the sidebar pane', error)
                } catch {}
                return () => {}
              }
            }),
          'dsh-h3-image: tab body',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('conversation.input.accessory', () =>
              ctx.slots.register({ name: 'conversation.input.accessory', id: 'h3-image', order: 5 }, Chip),
            ),
          'dsh-h3-image: composer accessory',
        )
      },
    }
  },
})
