# MiniMax 生图 · DSH 插件

![version](https://img.shields.io/badge/version-3.4.1-blue)
![license](https://img.shields.io/badge/license-MIT-green)
![node](https://img.shields.io/badge/node-%3E%3D20-informational)
![platform](https://img.shields.io/badge/platform-DSH%20Desktop-5b6cff)

在 [DSH](https://github.com/deepseek-ai) 右侧栏里直接调用 MiniMax H3-Image 生图和改图：写提示词、挑比例、拖几张参考图，点一下出图；出过的图按「创作记录 / 我的收藏 / 我的图集」归档，存在你自己的文件夹里。助手也可以通过 `generate_image` 工具调用它。

| 浅色 | 深色 |
| --- | --- |
| ![面板浅色](docs/panel-light.jpg) | ![面板深色](docs/panel-dark.jpg) |

## 功能

- **文生图 / 参考图改图**：11 种尺寸比例（含 `auto`）、1K / 2K / 4K、一次 1–4 张；参考图一次最多 8 张，可拖拽、可 `Ctrl+V` 粘贴。
- **创作记录**：最近 60 张，含提示词、尺寸、模型，点开看大图。
- **我的收藏**：图块左上角星标一键收藏，收藏列表单独一栏。
- **我的图集**：新建图集 = 在输出目录建一个同名文件夹，加入的图片复制副本进去；支持改名、删除、把图移到别的图集。
- **图块操作**：复制图片到剪贴板、插入到当前对话、按原参数再来一次、指定图集、删除图片；也支持勾选后批量删除。
- **输出到你自己的目录**：默认 `~/Pictures/DSH-Images`，可改；底部一键在资源管理器里打开。
- **给助手用的工具**：`generate_image` 支持 `prompt` / `aspect_ratio` / `area` / `size` / `n` / `image_paths`。

## 安装

1. 克隆或下载本仓库到本地：

   ```bash
   git clone https://github.com/duoluoluo2026/dsh-h3-image.git
   ```

2. 在 DSH 里安装这个目录：打开 **插件** 页 → **安装本地插件** → 选到 `dsh-h3-image` 这个文件夹。
3. 配好 API Key（见下一节），刷新窗口后重开右侧栏的 **生图** 标签。

更新时同一路径再装一次会生成新的插件副本；旧的可以先在插件页移除，避免列表里出现两份。

## 配置

配置写在 `cordis.patch.yml`（作为默认值），也可以在 DSH 的插件设置里覆盖：

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `apiKey` | `''` | MiniMax 开放平台的 Key。也可以改用环境变量 `MINIMAX_API_KEY` |
| `baseUrl` | `https://api.minimaxi.com` | 国内站；国际站是 `https://api.minimax.io`（两站 Key 不通用） |
| `model` | `MiniMax-H3-Image` | 另有 `MiniMax-H3-Image-Highspeed` |
| `defaultArea` | `2K` | 面板默认清晰度：`1K` / `2K` / `4K` |
| `outputDir` | `~/Pictures/DSH-Images` | 图片和索引存放位置 |
| `maxImages` | `4` | 一次最多出几张 |
| `timeoutMs` | `600000` | 单次请求超时 |

> **安全**：不要把 Key 写进 `cordis.patch.yml` 再提交。仓库里的 `apiKey` 保持空字符串，Key 放插件设置或环境变量；`npm run check` 会检查有没有疑似写死的密钥。

## 使用

- **面板**：右侧栏「生图」标签，从上到下是模型卡、提示词、参考图、尺寸比例、清晰度、创作记录，底部是保存路径和「立即生成」。
- **助手**：直接说「画一张……」，或在对话里让我用 `generate_image`；给了本地图片路径就会走改图。
- **输出**：图片按时间命名，索引存在输出目录的 `index.json`（最多 240 条），图集记录在 `albums.json`。

## 目录结构

```
dsh-h3-image/
├─ lib/
│  ├─ index.js          # 插件宿主：配置、MiniMax 调用、本地存储、HTTP 接口、generate_image 工具
│  └─ client.js         # 右侧栏面板（React，构建时打包）
├─ assets/
│  └─ minimax-mark.png  # 品牌标（面板缩略图与 favicon）
├─ locale/              # 中英文案
├─ design/              # 面板的静态设计稿（可浏览器直接打开，不参与运行）
├─ docs/                # README 用截图
├─ scripts/check.mjs    # 仓库自检（CI 也跑这个）
├─ cordis.patch.yml     # 插件默认配置
├─ icon.svg             # 插件列表图标
└─ package.json
```

## 开发

```bash
npm run check        # 语法 + 结构 + 密钥 + 资源引用自检，不需要装依赖
```

- 面板的视觉稿在 `design/panel.html`，直接用浏览器打开就能看，四个状态：`?state=default`、`generating`、`result`、`error`；设计变量在 `design/tokens.css`（深浅两套，跟 DSH 主题走）。
- `lib/client.js` 里是面板实现，`lib/index.js` 里是宿主逻辑；改完 `npm run check`，再到 DSH 里重装本地插件验证。

### HTTP 接口

面板通过下面这些接口和宿主通信（都挂在 `/dsh-h3-image` 下）：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/brand.png` | 品牌标 |
| GET | `/api/status` | Key 是否就绪、模型、比例、上限、输出目录 |
| GET | `/api/history?limit=` | 创作记录（默认 18，上限 60） |
| POST | `/api/generate` | 生图 / 改图，body 里 `images` 非空走改图 |
| POST | `/api/favorite` | 收藏 / 取消收藏 |
| GET / POST | `/api/albums` | 图集列表 / 新建图集 |
| POST | `/api/albums/rename`、`/api/albums/delete` | 图集改名 / 删除 |
| POST | `/api/albums/images` | 图集成员全量覆盖 |
| POST | `/api/albums/assign` | 把一张图移到别的图集 |
| POST | `/api/images/delete`、`/api/images/delete-batch` | 删除单张 / 批量删除 |
| POST | `/api/open-folder` | 在文件管理器里打开输出目录 |
| GET | `/file/<name>` | 读取输出目录里的图片 |

> **POST 门禁**：所有 POST 接口要求同源（`Origin` 与服务地址一致）并携带 `X-DSH-H3-Image-Client: 1` 头，面板会自动带上；不满足的请求返回 403。这是为了挡跨站网页伪造请求（CSRF），比如拿着你的 Key 悄悄生图或删图。

## 已知限制

- 面板一次最多 8 张参考图（接口本身允许 16），单张压到 2048px 后再上传。
- 一张图只属于一个图集（「指定图集」是移动，不是同时加到多个）。
- 「插入图片」是把图拼进当前对话的输入框，依赖 DSH 输入框接收粘贴图片；不生效时会提示改用「复制图片」。

## 致谢与声明

- 生图能力由 [MiniMax](https://www.minimaxi.com/) 的 H3-Image 接口提供，按量计费；本项目只是它的 DSH 前端。
- 「MiniMax」名称与标识归 MiniMax 所有，这里仅用于标注插件调用的是哪家服务。
- 本项目与 MiniMax 官方无关，也不是 DSH 官方插件。

## 许可证

[MIT](LICENSE) © 2026 liruiqing
