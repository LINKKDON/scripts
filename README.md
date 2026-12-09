# scripts

个人脚本集合：Shadowrocket / Surge 模块，以及浏览器用户脚本（Tampermonkey）。

## 文件

| 路径 | 说明 |
|---|---|
| `spotify.sgmodule` | Spotify 模块（jsDelivr 版，脚本地址钉到具体 commit） |
| `spotify-raw.sgmodule` | Spotify 模块（GitHub 直链版，脚本地址跟随 `main`） |
| `js/spotify-sr.js` | Spotify 单文件脚本（protobufjs bundle + schema + 请求/响应双阶段逻辑） |
| `userscripts/translator.user.js` | 翻译机（修复版）：把常用社交网站的内容翻译成中文 |

## Spotify

### 功能

- 去播放广告
- 恢复歌手 / 专辑完整列表（`platform=iphone` 改 `ipad`）
- 去随机播放
- 账户属性改写：`type=premium`、`ads=false`、`on-demand=true`、`unrestricted=true`、`player-license=premium`
- 账户页 Free → Premium（`identity/v3/user/username` JSON 改写）
- 进度条可拖动
- 拒绝 Spotify 的 QUIC（迫使回退 TCP 以便 MITM）并拦截遥测端点

### 相对上游的两处关键修改

1. **删掉 `streaming-rules` 的空字符串覆盖**。上游 `spotify-proto.js` 里有 `set("streaming-rules", { stringValue: "" })`，空串会让客户端解析不到流媒体规则、回退 Free 默认限制（禁 seek）。删除后保留服务端原值。
2. **新增 `identity/v3/user/username` 响应改写**。这是账户页显示 Free/Premium 的数据来源，上游完全没处理。

### 使用方法

二选一导入 Shadowrocket：

```
# jsDelivr 版（国内访问较稳）
https://cdn.jsdelivr.net/gh/LINKKDON/scripts@main/spotify.sgmodule

# GitHub 直链版（脚本始终是 main 最新）
https://raw.githubusercontent.com/LINKKDON/scripts/main/spotify-raw.sgmodule
```

导入后必须确认：

- 模块已启用
- HTTPS 解密（MITM）已开
- 根证书已安装并在「证书信任设置」里信任
- Spotify 的流量确实走代理

### 生效时机

`bootstrap/v1/bootstrap` 只在 App **冷启动**时请求一次，之后走客户端缓存。所以改完脚本后必须真正冷启动才能看到效果——上滑杀 App 不够（Spotify 挂后台音频，iOS 会保活进程），最可靠的是重启手机。

### 更新脚本后

- **jsDelivr 版**：`spotify.sgmodule` 里的 `script-path` 钉在具体 commit（绕开 `@main` 的分支缓存）。更新 `js/spotify-sr.js` 后要把这里的 commit 改成新的，再 purge 模块本身（jsDelivr 有 12 小时缓存）：

  ```
  https://purge.jsdelivr.net/gh/LINKKDON/scripts@main/spotify.sgmodule
  ```

- **GitHub 直链版**：直接跟随 `main`，推送后几分钟内生效。

### 说明

脚本会改写 `*.spclient.spotify.com` 的响应体，属于本地 MITM 改写，仅影响本机客户端表现。服务端若按账号做标记（强制登出等），本地改写无法绕过。

## 翻译机（修复版）

基于 HolynnChen「翻译机」0.99 修复重构的 Tampermonkey 脚本。把社交网站、社区和游戏站上的帖子、评论翻译成中文，浏览器直接请求翻译服务，不经过中间服务器。

### 安装 / 更新

装好 Tampermonkey 后，在浏览器打开：

```
https://raw.githubusercontent.com/LINKKDON/scripts/main/userscripts/translator.user.js
```

脚本的 `@updateURL` / `@downloadURL` 指向这个地址，Tampermonkey 会按设置的间隔自动检查更新，也可以在管理面板里手动「检查更新」。推送新版本时必须提高 `@version`，否则不会被识别为更新。

### 支持的网站

- 社交：X（Twitter）、Facebook、Instagram、Threads、TikTok、Bluesky、Quora、5ch（5ch.net / 5ch.io）、Discord、Telegram Web。
- 视频与直播：YouTube（视频标题，首页/搜索/频道/观看页右侧推荐的列表标题，评论、直播聊天）、Twitch 聊天。
- 社区：Reddit（新版与 old.reddit）、Hacker News、GitHub（Issue/PR/Discussion 标题与正文、评论、README）。
- 游戏：Steam 商店（简介、关于此游戏、近期活动与公告及点开后的活动详情、用户评测）、Steam 新闻页（「查看所有更新」与单篇新闻）、Steam 社区（评测、创意工坊标题/浏览页列表标题/描述/留言、讨论帖）、Nexus Mods（模组标题/列表标题/简介/描述/评论、论坛帖子）。长篇正文（Steam「关于此游戏」、活动详情与新闻、创意工坊描述、讨论帖与回复、单篇评测，Nexus 模组描述与简介、论坛帖子，Reddit 帖子与评论、Hacker News 正文与评论、Quora 回答，GitHub 正文与 README，YouTube 移动版视频简介）按段落翻译，每段译文紧跟在该段下方，不再把整篇译文堆在最底下，代码块不翻译；评测里的「评测者的 PC 配置」不翻译。
- 列表里的标题译文显示在标题下方（较小字号，自动换行，最多 3 行，超出部分省略，悬停看完整译文），不会撑乱卡片；卡片被网站复用成别的内容时会自动换成新标题的译文。
- 「翻译标题」开关：控制面板的全局设置和「当前网站」里都可以关闭，关闭后视频/帖子/模组标题和各类列表标题都不翻译，正文和评论照常翻译。

### 控制面板

点击页面右侧的蓝色悬浮球打开（可拖动；不用时半透明，鼠标移上去恢复）。拖到浏览器左右边缘附近松手会自动吸附，大部分藏到边缘外，只露出一道浅色窄边（引擎异常时仍显示橙/红色），鼠标移上去滑出；油猴菜单「重置悬浮球位置」可恢复默认位置。悬浮球外圈表示状态：橙色表示当前引擎不可用、已自动切换，红色表示翻译暂停，灰色表示已关闭翻译。面板自动跟随系统深色/浅色模式，分三个标签页：

- **当前网站**：为这个网站单独选择翻译引擎（可选「跟随全局」或「关闭翻译」），单独设置「不翻译中文」「过滤 url」「显示翻译源」「替换式翻译」「懒翻译」；下方列出该网站的每个翻译位置，可单独开关并设置显示方式。
- **全局设置**：默认引擎、LLM 翻译配置，以及所有网站共用的选项。
- **网站规则**：树形列表「网站 → 规则 → 翻译位置」，点击网站展开。网站、规则、翻译位置各有开关，关闭网站会同时关闭它下面的所有规则；部分规则开启时网站开关显示为半开状态。首次打开时自动展开当前网站。

设置的优先级是 **翻译位置 > 网站 > 全局**，未单独设置的一项自动沿用上一级。

底部按钮：LLM 设置（跳到「全局设置」里的 LLM 翻译）、重试失败项、清空缓存。

### 功能

- 紧凑译文样式：译文显示在原文下方，字色稍淡、字号略小，左侧细竖线标识，引擎名显示为英文小标签（Bing、Google、Youdao、Caiyun、LLM），不再有分隔线和空行；替换模式下直接行内替换原文。
- 翻译中提示：请求超过 0.3 秒时，原文末尾显示三个跳动的小圆点，译文出来后自动消失；命中缓存时不显示。系统开启「减少动态效果」时不播放动画。
- 中文识别：中文里夹带的英文单词、代码、命令（如 `npm install`、`TypeScript`）按单词计算，不会再把这类中文内容（GitHub 上很常见）当成外文翻译。
- 懒翻译：内容滚动到可视区附近才请求翻译，长页面不会一次性发出大量请求；可在控制面板关闭。
- 设置即时生效：切换引擎、开关网站/选项、修改显示方式后无需刷新页面，多个标签页同步。
- 引擎故障时自动暂停一段时间并静默重试，不会在页面上刷满报错；控制面板的「重试失败项」可立即重新翻译报错内容。

### 翻译引擎

- 免 Key：必应、谷歌、有道（mobile）、彩云小译。谷歌在国内需要代理。
- LLM 翻译：接入你自己的大模型，支持 OpenAI 兼容接口（OpenAI、DeepSeek、通义千问、Kimi、智谱、OpenRouter、硅基流动、Ollama 等）。v1.10.0 起取代原来的 DeepL API、微软 Azure、Google Cloud（已移除，之前选它们的会自动改回必应）。
- 当前引擎失败时，会自动切换到下一个免 Key 引擎。切换只对当前页面生效，不改保存的选择，可在控制面板里关闭。LLM 翻译不会被自动选作备用，免得悄悄消耗付费额度。

#### LLM 翻译设置

在控制面板「全局设置 → LLM 翻译」里配置：

1. **接口地址**：填服务商的 OpenAI 兼容地址，可以只填域名、填到 `/v1`，或直接粘贴完整的 `/chat/completions` 地址，脚本会自动整理。例如 `https://api.deepseek.com`、`https://dashscope.aliyuncs.com/compatible-mode/v1`、`https://openrouter.ai/api/v1`、`http://localhost:11434`（Ollama）。
2. **API Key**：本地模型可留空。Key 只保存在油猴的脚本存储里，只发给你填的接口地址。
3. **模型**：填好地址和 Key 后自动获取模型列表（已过滤掉向量、语音、绘图等非对话模型）。模型框可直接输入搜索，支持模糊匹配（如 `gpt4o` 能找到 `gpt-4o-mini`，`ds chat` 能找到 `deepseek-chat`），↑↓ 选择、回车确认；列表里没有的模型可直接输入名称后回车使用。
4. **思考程度**：默认不发送，由模型自己决定；可选最少/低/中/高（`reasoning_effort`）。选好模型后会自动测试连接并检测接口是否接受这个参数，不接受的档位会自动不再发送；OpenRouter 等在模型列表里标明了支持参数的，直接按列表判断。翻译一般选「最少」或「低」就够，更快也更省。

说明：

- 第一次请求自定义的接口地址时，Tampermonkey 会弹窗询问是否允许跨域访问该域名，选「总是允许此域名」即可。
- 多条内容会合成一次请求（JSON 数组），模型没按格式返回时自动改为逐条翻译。
- 换模型后不沿用旧模型的缓存译文。
- 速度：LLM 翻译每批最多 4 段、最多 6 批同时请求，可视区内的内容优先；先完成的段落先显示，不用等整页翻完。批次变小后请求数会比以前多（每次都带一遍提示词，token 略增）。遇到限流（HTTP 429）会自动把并发减半，按服务要求的时间（Retry-After，没有则 4/8/12/16 秒）暂停发出新请求，再按新的并发重试受影响的批次，连续成功后逐步恢复；同一批重试 4 次后仍被限流才暂停 15 秒并提示；切换引擎或点「重试失败项」会恢复并发。模型没按格式返回批量结果时改为逐条翻译（每批最多 2 条同时），单条被拒只让该条显示错误，可用「重试失败项」重试；本地模型（Ollama 等）会在服务端排队，并发多了也不会报错。
- LLM 翻译出错时不会自动换成其他引擎（避免把内容发给你没选的服务）：Key 无效、地址或模型名错误（401/403/404）直接提示原因并暂停，不反复重试；单批内容被拒（400，如内容审核、过长）只影响这一批。
- 接口地址是 http 的远程服务器时，面板会提醒 Key 会明文传输。API Key 建议直接粘贴，不要逐字输入。

### 注意

- 和原版「翻译机」同时启用会重复翻译，装好后请停用原版。
- 脚本更新后请刷新所有已打开的页面。没刷新的页面还在运行旧版本，可能把新版本里才有的设置（例如 v1.10 新增的「LLM 翻译」引擎）改回默认值；v1.11 起不会再这样覆盖更新版本的设置。
- 翻译缓存存在当前标签页的 `sessionStorage` 里，关闭标签页即清空。
- 不翻译 YouTube CC 字幕（v1.9.0 起移除）。脚本无法稳定读取完整字幕轨，效果不可靠；需要双语字幕请使用专门的扩展（如沉浸式翻译、Language Reactor），只需要中文字幕可用 YouTube 自带的「字幕 → 自动翻译 → 中文」。
- 直播聊天（YouTube、Twitch）消息量大时可能触发免费接口限流，进入暂停；不需要时可在控制面板关掉对应选项。
