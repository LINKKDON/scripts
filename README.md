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

- 社交：X（Twitter）、Facebook、Instagram、Threads、TikTok、Bluesky、Quora、5ch、Discord、Telegram Web。
- 视频与直播：YouTube（视频标题，首页/搜索/频道/观看页右侧推荐的列表标题，评论、双语 CC 字幕、直播聊天）、Twitch 聊天。
- YouTube 双语字幕：打开 CC 后，脚本读取播放器加载的整条字幕，按句子重新切分（自动生成的字幕按停顿和长度断句），自己绘制「译文 + 原文」两行字幕并隐藏 YouTube 原字幕。当前这句优先翻译，后面的句子在后台逐批预翻译，拖动进度条后从新位置继续。控制栏出现时字幕自动上移。在控制面板「当前网站 → CC字幕 → 字幕设置」里可选样式（醒目的黄字描边 / 仿 YouTube 黑底白字）、译文位置（上方/下方）和字号。字幕本身已是中文（包括用了 YouTube 自动翻译）或读取失败时，保留 YouTube 原字幕不做改动；如果一直没有出现双语字幕，把 CC 关掉再打开一次。
- 社区：Reddit（新版与 old.reddit）、Hacker News、GitHub（Issue/PR/Discussion 标题与正文、评论、README）。
- 游戏：Steam 商店（简介、关于此游戏、近期活动与公告、用户评测）、Steam 社区（评测、创意工坊标题/浏览页列表标题/描述/留言、讨论帖）、Nexus Mods（模组标题/列表标题/简介/描述/评论、论坛帖子）。Steam「关于此游戏」整段作为一块翻译，译文放在标题下方，不再逐行拆分；评测里的「评测者的 PC 配置」不翻译。
- 列表里的标题译文显示在标题下方（较小字号，自动换行，最多 3 行，超出部分省略，悬停看完整译文），不会撑乱卡片；卡片被网站复用成别的内容时会自动换成新标题的译文。
- 「翻译标题」开关：控制面板的全局设置和「当前网站」里都可以关闭，关闭后视频/帖子/模组标题和各类列表标题都不翻译，正文和评论照常翻译。

### 控制面板

点击页面右侧的蓝色悬浮球打开（可拖动；不用时半透明，鼠标移上去恢复）。拖到浏览器左右边缘附近松手会自动吸附，大部分藏到边缘外，只露出一道浅色窄边（引擎异常时仍显示橙/红色），鼠标移上去滑出；油猴菜单「重置悬浮球位置」可恢复默认位置。悬浮球外圈表示状态：橙色表示当前引擎不可用、已自动切换，红色表示翻译暂停，灰色表示已关闭翻译。面板自动跟随系统深色/浅色模式，分三个标签页：

- **当前网站**：为这个网站单独选择翻译引擎（可选「跟随全局」或「关闭翻译」），单独设置「不翻译中文」「过滤 url」「显示翻译源」「替换式翻译」「懒翻译」；下方列出该网站的每个翻译位置，可单独开关并设置显示方式。
- **全局设置**：默认引擎和所有网站共用的选项。
- **网站规则**：整体启用或停用某个网站的规则。

设置的优先级是 **翻译位置 > 网站 > 全局**，未单独设置的一项自动沿用上一级。

底部按钮：填写 API Key、重试失败项、清空缓存。

### 功能

- 紧凑译文样式：译文显示在原文下方，字色稍淡、字号略小，左侧细竖线标识，引擎名显示为英文小标签（Bing、Google、Youdao、Caiyun、DeepL、Azure、Google Cloud），不再有分隔线和空行；替换模式下直接行内替换原文。
- 翻译中提示：请求超过 0.3 秒时，原文末尾显示三个跳动的小圆点，译文出来后自动消失；命中缓存时不显示。系统开启「减少动态效果」时不播放动画。
- 中文识别：中文里夹带的英文单词、代码、命令（如 `npm install`、`TypeScript`）按单词计算，不会再把这类中文内容（GitHub 上很常见）当成外文翻译。
- 懒翻译：内容滚动到可视区附近才请求翻译，长页面不会一次性发出大量请求；可在控制面板关闭。CC 字幕始终立即翻译。
- 设置即时生效：切换引擎、开关网站/选项、修改显示方式后无需刷新页面，多个标签页同步。
- 引擎故障时自动暂停一段时间并静默重试，不会在页面上刷满报错；控制面板的「重试失败项」可立即重新翻译报错内容。

### 翻译引擎

- 免 Key：必应、谷歌、有道（mobile）、彩云小译。谷歌在国内需要代理。
- 需 Key：DeepL API、微软 Azure、Google Cloud，在控制面板里填写。
- 当前引擎失败时，会自动切换到下一个可用引擎。切换只对当前页面生效，不改保存的选择，可在控制面板里关闭。

### 注意

- 和原版「翻译机」同时启用会重复翻译，装好后请停用原版。
- 翻译缓存存在当前标签页的 `sessionStorage` 里，关闭标签页即清空。
- 直播聊天（YouTube、Twitch）消息量大时可能触发免费接口限流，进入暂停；不需要时可在控制面板关掉对应选项。
