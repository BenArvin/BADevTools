# BA DevTools

可离线使用的纯浏览器开发工具箱，也可发布到 GitHub Pages。`docs/index.html` 是 Dashboard；每个工具都有独立 HTML 入口，站内链接与资源均使用相对路径。编解码工作台支持 URL 组件、标准 Base64、ASCII 转义、UTF-8 转换，以及 SHA-1 和 MD5 单向摘要。左栏输入原文后点「编码 →」，或在右栏粘贴编码后点「← 解码」。ASCII 默认使用 Unicode 转义（`中文` ↔ `\u4e2d\u6587`），也可选择标准 ASCII 十进制码。UTF-8 默认提供参考页的 HTML 字符引用（`中文` ↔ `&#x4E2D;&#x6587;`）；需要实际字节时选择「UTF-8 十六进制字节」（`e4 b8 ad e6 96 87`）。输入不上传、不持久化，运行时不依赖远程服务或 CDN。

每种编码器及其表示格式各自保留左右两栏的草稿。切换后再回来可继续编辑，刷新后清空。MD5 同时列出完整 32 位和中间 16 位；SHA-1 列出完整 40 位、前 16 位和前 8 位。每种长度均可分别复制小写或大写值，短格式只是完整摘要的截取。

编解码工作台的「开发转换」提供三个入口。**LLDB → JSON** 用于 Xcode `po` 打印的 Foundation 字典与数组描述（`{ key = value; }`、`(item, item)`），不执行调试命令。引号内的值保留为字符串，`\Uhhhh` 按 UTF-16 解码。默认按原始数字文本输出；若后续用 JavaScript 读取长 ID，可选「超大整数转字符串」避免精度损失。**OC 字符串**和 **JS 字符串**在左栏实际文本与右栏源码字面量之间转换，支持引号、反斜杠和多行，不执行源码。

## 离线使用

下载并解压项目，保留 `docs/` 的目录结构，用浏览器双击打开 `docs/index.html`。也可以直接打开 `docs/tools/codec/index.html`、`docs/tools/timestamp/index.html`、`docs/tools/format/index.html`、`docs/tools/log/index.html` 或 `docs/tools/diff/index.html`。所有工具均可断网使用，不需要安装依赖、构建或启动服务器。

文本对比页左侧输入原文，右侧输入修改稿，点击「开始对比」（或 Ctrl/Cmd + Enter）。两侧按行号对齐：红色表示删除，绿色表示新增，修改行内用深色标出具体改动。全部结果在同一页连续滚动，无需翻页。右侧缩略图展示全文改动与当前可见范围。悬停可预览原文、修改稿和行号，点击可直接定位到对应行；聚焦缩略图后也可用上下方向键选择差异、回车跳转。点「返回编辑」会保留两侧输入。

格式化工作台支持严格 JSON、YAML/YML、JavaScript 和 HTML。选择格式，粘贴原文后点击「格式化」（或 Ctrl/Cmd + Enter）。JSON、JavaScript 和 HTML 还可点击「压缩」：JSON 只剔除字符串外的空白，JS 不重命名变量，HTML 清理普通注释与排版空白，保留预格式化文本和内嵌脚本、样式。压缩结果显示在右栏，并列出压缩前后的 UTF-8 字节数。选择 JSON 后可点「转为 YAML」，选择 YAML / YML 后可点「转为 JSON」；转换不改动原文，YAML 注释不会写入 JSON。语法错误或无法转换的值会在原文中标出，并显示行列号。用于格式化的库及许可已包含在 `docs/tools/format/vendor/`；仅在维护依赖时需要运行 `npm ci` 和 `npm run vendor:format` 来重新生成离线资源。

当前 Unix 时间戳可切换秒或毫秒，点击数字复制此刻显示的值。时间戳转日期和日期转时间戳各自选择输入或输出单位（秒或毫秒），切换单位即可重新转换，不改动另一栏。日期的小数秒最多保留 3 位；转为秒时如需向下取整，页面会提示。默认时区为 UTC+08:00，也可选择 UTC 或在日期中写明偏移。

日志检查页点击「导出 PDF」即可下载当前筛选结果，不需要打印或上传日志。原文中的批注选区保留虚线下划线，批注以同色文字另起一行；跨行批注只说明一次。用于 PDF 的引擎、中文字体与许可在 `docs/tools/log/vendor/`，首次导出时才加载。维护者可用 `npm ci` 和 `npm run vendor:log-pdf` 重新生成离线资源。

如果浏览器限制剪贴板权限，点击对应栏的「复制」后可手动复制选中的文本。

## 可选：发布到 GitHub Pages

将代码推送至 GitHub 仓库的 `main` 分支。进入 **Settings → Pages → Build and deployment**，选择 **Deploy from a branch → main → /docs → Save**。发布完成后打开设置中显示的站点链接。若仓库名为 `BADevTools`，默认地址为 `https://<用户名>.github.io/BADevTools/`。可将该地址填入仓库的 About → Website。

## 验证

使用 Node.js 22 或更高版本运行 `npm test`，无需安装依赖。
