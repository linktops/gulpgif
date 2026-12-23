# gulpgif · 拾帧

从 X 书签中批量导出 GIF 的浏览器扩展，适用于 Ego、Chrome 和 Edge。你可以预览动图、逐项勾选，再将选中的内容打包为 ZIP。转换和打包都在浏览器本地完成。

## 快速开始

1. [下载仓库 ZIP](https://github.com/linktops/gulpgif/archive/refs/heads/main.zip) 并解压，或克隆本仓库。
2. 在 Ego 或 Chrome 打开 `chrome://extensions/`，在 Edge 打开 `edge://extensions/`。启用开发者模式，选择加载未打包的扩展程序，选中包含 `manifest.json` 的 `extension` 文件夹。
3. 登录 X，点击「拾帧」图标，再点「扫描书签」。让自动打开的书签页保持在前台。
4. 扫描结束后勾选动图，选择保存位置，点击「导出所选」。

同一动图会自动去重。导出清单记录来源帖子和处理结果。收藏日期依据书签排序时间估算，缺少可用数据时显示「未提供」。详见[安装说明](安装说明.txt)。

## 实现

- `background.js` 在点击图标后打开独立扩展页。`app.js` 协调扫描和下载，使用当前窗口中新建的书签页。
- `capture.js` 在带任务标记的书签页中提取帖子编号、媒体信息、书签排序索引和分页状态。`reader.js` 在隔离环境中滚动和读取页面，补充可见的动图缩略图。
- `review.js` 分页显示静态预览和可用的收藏日期。优先使用 X 缩略图，缺失时按需从 MP4 读取第一帧。用户可独立勾选动图和选择保存方式。
- `library.js` 校验媒体域名，以去掉查询参数的路径去重。`convert.js` 与 `encoder.js` 通过浏览器视频解码器、Canvas 和 Worker 生成循环 GIF。
- `archive.js` 逐条写入浏览器的源私有文件系统，最终通过下载管理器保存 ZIP。正常结束或取消时删除临时文件，异常关闭后下一次任务会覆盖旧临时文件。
- 网页数据结构可能改变。若出现限流、未连接或长时间没有新内容，面板提供恢复或部分导出选项。没有持久化书签数据库。

## 验证与打包

- `node --test tests/library.test.mjs` 使用 Node.js 24 测试媒体筛选、去重、域名限制、引用帖和分页。
- `python tests/smoke.py` 在 Windows 临时 Edge 配置中使用回环地址模拟书签与媒体。需要 Pillow、websocket-client 和 imageio-ffmpeg。不会使用个人浏览器资料。
- `python tools/package.py` 用 Python 标准库创建可解压安装的发行包，包含扩展、许可证和中文说明。
- `python tools/icons.py` 用 Pillow 重新生成图标。

## 许可证与素材

项目原创代码采用 [MIT 许可证](LICENSE)。博客头像和椎名真白插画来自 Duan Blog，相关美术素材的权利归各自权利人所有，使用时请单独确认授权。

发行包已包含 gifenc 1.0.3（MIT）和 @zip.js/zip.js 2.8.11（BSD-3-Clause）的浏览器发行文件及许可证，位于 `extension/vendor`。无需安装 npm 依赖，也不加载远程脚本。
