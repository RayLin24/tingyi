# 隐私说明与上架前自检

本文只做可逆准备，**不会**把听译提交到 Chrome 网上应用店，也不会改仓库可见性。

## 产品边界

- 无需注册、登录或 API Key。
- 不设时长额度，不接必须付费的云端服务。
- 不使用麦克风，不上传视频文件或原始音轨。
- 设置、术语表和音色健康记录只存在本机浏览器。

## 会离开浏览器的数据

| 情况 | 送出的内容 | 去向 |
| --- | --- | --- |
| 需要翻译且浏览器翻译不可用 | 字幕文本 | Google 公开翻译接口 |
| 使用在线音色 | 将要朗读的文本 | 微软朗读服务 |
| 首次本机听写、章节分析或日语本机音色 | 模型文件请求 | Hugging Face 等公开模型托管 |
| 读取站点字幕 | 站点自己的字幕请求 | 当前视频网站 |

扩展不会把观看记录、术语表或设置发到听译自己的服务器。听译没有自建后端。

## 权限

| 权限 | 用途 |
| --- | --- |
| `storage` | 保存语言、音色、音量、字幕和术语表 |
| `offscreen` | 在后台页合成语音、听写和章节分析 |
| `tts` | 在线音色失败时改用系统语音 |
| `declarativeNetRequestWithHostAccess` | 仅对已授权域名 `speech.platform.bing.com` 的公开朗读 WebSocket 补上浏览器要求的请求头（避免申请宽泛的 `declarativeNetRequest` 警告） |
| `scripting` / `activeTab` | 用户允许后，给尚未内置的网站以主世界 `document_start` + 内容脚本方式注入字幕钩子与配音面板 |
| `web_accessible_resources` | 仅对 YouTube 域名开放 `page/hook.js`，不向 `<all_urls>` 暴露任何可指纹识别资源 |
| 已列出的站点与翻译、朗读、模型托管域名 | 读字幕、翻译、配音与按需下载模型（含 YouTube、Udemy、Coursera、B 站及 `*.hdslb.com`、X/Twitter 及 `*.twimg.com`、Gumroad、Google 翻译、微软朗读、Hugging Face `huggingface.co` / `cdn-lfs.huggingface.co` / `*.hf.co`） |
| 可选的 `http://*/*`、`https://*/*` | 仅在用户对当前站点点击允许后使用 |

没有申请 `tabs` 或浏览历史权限，也没有申请麦克风、摄像头或身份权限。`activeTab` 只在用户打开弹窗并操作时生效；`manifest.json` 已声明 `minimum_chrome_version: "116"`。

## 上架前核对（人工，不自动提交）

1. 确认 `manifest.json` 版本、名称、图标尺寸（16/48/128 PNG）、`minimum_chrome_version` 与说明（<=132 字）和商店文案一致。
2. 运行 `npm run check`、`npm test` 与 `npm run pack`，检查生成的 `dist/tingyi-<version>.zip` 根目录直接包含 `manifest.json`（可直接上传商店），且不含 `test/`、`docs/`、`scripts/`；同时可用 `dist/tingyi/` 目录本地加载测试。
3. 用解压目录加载扩展，走一遍：打开面板、配音、切音色、术语表、导出设置、失败后重试。
4. 隐私政策需写明上表中的第三方请求。可用本文件作为草稿，发布前再由维护者审阅。
5. 不在截图、日志或设置导出里写入密钥、Cookie 或个人账号。
6. 商店若要求隐私实践表，按“不收集用户数据、部分功能依赖第三方处理字幕文本”填写，并再次人工确认。

## 明确不做的事

- 不在持续集成里上传商店。
- 不把测试配置、开发脚本或验证文档打进扩展 zip。
- 不引入必须付费或强制登录的依赖。
