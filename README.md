# 小吾粘贴板

> 正在持续更新中

一个简单好用的在线粘贴板：粘贴文字或代码，点“保存”就生成一个分享链接，
对方打开就能看到带语法高亮和行号的内容。免注册，开箱即用。

基于 [Haste](https://github.com/jirutka/haste-server)（MIT 协议）二次开发，
原项目是一个 Node.js 写的 pastebin 服务，可用文件、Redis、Postgres 等多种
方式存储。本版默认用文件存储，不用装数据库。


## 功能

- **粘贴分享**：粘贴文字或代码，保存后得到短链接，自动识别语言并高亮
- **粘贴有效期**：新建时可选永久 / 1 小时 / 1 天 / 7 天 / 30 天，过期自动删除
- **一键复制链接**：保存后点“链接”就能复制分享地址，HTTP 下也有降级方案
- **复制全文 / 下载**：一键复制整篇内容，或下载为 `.txt` 文件
- **复制并编辑**：把已保存的粘贴拿回来改，改完生成新链接
- **查看原文**：`/raw/<key>` 直接看纯文本，方便 curl 下载
- **命令行上传**：`curl -X POST --data-binary @文件.txt <本站地址>/documents`
- **全中文界面**：按钮、提示、关于页、报错信息全部中文
- **手机优先**：操作栏通栏排布，编辑器字号 16px，390px 下无横向溢出


## 与原版的不同

| 方面 | 原版 | 本版 |
| --- | --- | --- |
| 界面语言 | 英文 | 全中文 |
| jQuery | 谷歌 CDN 加载 1.7.1 | 本地 jQuery 3.7.1，零外部请求 |
| 分享按钮 | Twitter 分享 | 去掉，换成复制链接 / 复制全文 / 下载 |
| 有效期 | 文件存储不支持过期 | 文件存储实现按条目过期，过期自动删文件 |
| 超大粘贴 | 等整个请求体传完才报超限 | 接收中一旦超限立即 400 并中断上传 |
| 图标字体 | hastebin-icons + Exo 2 字体文件 | 内联 SVG 图标 + 系统字体，仓库全是文本文件 |
| 样式 | 深色编辑器 | 保留深色编辑器气质，改松绿点缀 |
| 推广外链 | hastebin.com、Twitter、客户端列表 | 全部去掉，只留本仓库链接 |


## 部署

环境：Node.js 16+、npm，不需要数据库。

```bash
git clone https://github.com/xiaowucom/hastebin-cn.git
cd hastebin-cn
npm install --omit=dev
node server.js
```

默认监听 `0.0.0.0:7777`，粘贴存在 `./data` 目录。
改配置直接编辑 `config.json5`，或用环境变量指定配置文件：

```bash
CONF=/path/to/config.json5 node server.js
```

常用配置项（`config.json5`）：

- `host` / `port`：监听地址和端口，默认 `0.0.0.0` / `7777`
- `keyLength`：分享链接 key 的长度，默认 7
- `keyGenerator.type`：`phonetic`（易读）或 `random`（随机）
- `storage.type`：`file`（默认，存 `./data`，支持过期）
  或 `redis` / `postgres` / `memcached`（需自行装对应服务）
- `pasteMaxSize`：单条粘贴最大体积（KB），默认 384
- `documents`：内置静态文档，默认 `about` 对应 `about.md`

生产建议用 systemd 托管 + nginx 反代，例如：

```ini
# /etc/systemd/system/hastebin-cn.service
[Service]
Type=simple
User=hastebin
WorkingDirectory=/opt/hastebin-cn
Environment=CONF=/opt/hastebin-cn/config.json5
ExecStart=/usr/local/bin/node server.js
Restart=on-failure
```

```nginx
# nginx 监听 8083，反代到本机 7777
server {
    listen 8083;
    location / {
        proxy_pass http://127.0.0.1:7777;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        client_max_body_size 1m;
    }
}
```

数据目录（`storage.path`）要让运行用户可写；粘贴文件本身按 key 的 md5
命名，无法从链接反推文件名。


## 快捷键

| 快捷键 | 作用 |
| --- | --- |
| Ctrl+S / Cmd+S | 保存 |
| Ctrl+N / Cmd+N | 新建 |
| Ctrl+E / Cmd+E | 复制并编辑 |
| Ctrl+D / Cmd+D | 查看原文 |
| Tab | 输入两个空格 |


## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST /documents` | 请求体为原文，可带请求头 `X-Paste-Expires: <秒数>` | 返回 `{ key, expiresAt }` |
| `GET /documents/:key` | | 返回 `{ data, key, createdAt, expiresAt }` |
| `GET /raw/:key` | | 返回纯文本原文 |
| `GET /:key` | | 打开查看页 |
| `GET /:key.<ext>` | 如 `/abc1234.py` | 按后缀指定高亮语言打开 |


## 协议

MIT 协议。原项目 Haste 版权归 John Crepezzi、Jakub Jirutka 所有，
本版二次开发部分的修改同样遵循 MIT 协议，详见 [LICENSE](LICENSE)。
