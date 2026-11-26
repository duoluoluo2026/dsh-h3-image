# 参与开发

欢迎提 issue 和 PR。改动不大时直接开 PR 就行，大的改动建议先开 issue 说一下思路。

## 环境

- Node.js ≥ 20（只用到标准库，没有安装依赖这一步）
- DSH Desktop（要真机验证面板）

```bash
git clone https://github.com/duoluoluo2026/dsh-h3-image.git
cd dsh-h3-image
npm run check
```

## 改完之后

1. `npm run check` 必须全绿：它会检查两个入口的语法、必需文件是否齐全、面板有没有引用品牌图、以及**有没有把 API Key 写进仓库**。
2. 动到面板视觉的，先用浏览器打开 `design/panel.html` 看四个状态（`?state=default` / `generating` / `result` / `error`），深浅色都看一遍。
3. 动到宿主逻辑的，在 DSH 里重装本地插件，跑一遍生图、改图、收藏、图集、删除。
4. 有行为变化就更新 `CHANGELOG.md` 的「未发布」段。

## 约定

- 提交信息用 `feat:` / `fix:` / `docs:` / `refactor:` / `chore:` 开头，一句话说清做了什么。
- 代码风格看 `.editorconfig`：两空格缩进、LF、UTF-8、文件末尾留一个换行。
- 不要提交 `node_modules/`、生成的图片、`index.json`、`albums.json`，也不要提交任何 Key。
- 图片资源尽量压过再放进来（README 截图控制在 100KB 以内）。

## 许可证

提交的代码按 [MIT](LICENSE) 授权。
