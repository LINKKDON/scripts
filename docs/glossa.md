# Glossa

> 本文档复制自 [LINKKDON/glossa](https://github.com/LINKKDON/glossa) 的 README，仅供合集查阅。脚本由 glossa 仓库维护，安装与自动更新都指向该仓库，请以 glossa 仓库为准。

[![Install](https://img.shields.io/badge/install-Tampermonkey-00485B?logo=tampermonkey)](https://raw.githubusercontent.com/LINKKDON/glossa/main/dist/glossa.user.js)
[![Release](https://img.shields.io/github/v/release/LINKKDON/glossa)](https://github.com/LINKKDON/glossa/releases)
[![CI](https://github.com/LINKKDON/glossa/actions/workflows/ci.yml/badge.svg)](https://github.com/LINKKDON/glossa/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/LINKKDON/glossa/blob/main/LICENSE)

把社交网站、社区和游戏站上的外文内容翻译成中文的 Tampermonkey 脚本。长文逐段翻译，淡色译文紧跟在每段原文下方，像写在行间的注释，不打断阅读；浏览器直接请求翻译服务，不经过任何中间服务器，也可以接入你自己的大语言模型（OpenAI 兼容接口）。

## 特点

- **逐段对照**：长篇正文按段落翻译，每段译文就在该段下方；标题、聊天等短内容译文紧跟原文。
- **覆盖常用网站**：X、YouTube、Reddit、GitHub、Hacker News、Steam、Nexus Mods 等 20 多个网站，按网站和具体位置（标题、正文、评论……）精细开关。
- **多种引擎**：必应、谷歌、有道、彩云小译免 Key 可用；也可接入 OpenAI、DeepSeek、通义千问、Ollama 等大模型。
- **不打扰**：内容滚动到附近才翻译，已经是中文的内容不翻译，引擎故障时自动暂停、静默重试。

## 安装 / 更新

1. 安装浏览器扩展 [Tampermonkey](https://www.tampermonkey.net/)。
2. 在浏览器打开下面的地址，在 Tampermonkey 弹出的页面里点「安装」：

   ```
   https://raw.githubusercontent.com/LINKKDON/glossa/main/dist/glossa.user.js
   ```

Tampermonkey 会按设置的间隔自动检查更新，也可以在管理面板里手动「检查更新」。

如果同时开着其他会翻译网页正文的脚本或扩展，同一段内容可能会被翻译两次，建议在对应网站上只保留一个。

## 支持的网站

- 社交：X（Twitter）、Facebook、Instagram、Threads、TikTok、Bluesky、Quora、5ch（5ch.net / 5ch.io）、Discord、Telegram Web。
- 视频与直播：YouTube（视频标题，首页/搜索/频道/观看页右侧推荐的列表标题，视频简介、评论、直播聊天；移动版 m.youtube.com 的视频标题、列表标题、简介和评论）、Twitch 聊天。
- 社区：Reddit（新版与 old.reddit）、Hacker News、GitHub（Issue/PR/Discussion 标题与正文、评论、README，包括表格单元格；提交详情页和提交列表页的提交标题与提交说明，以及仓库首页最新提交点开详情后的说明，硬换行的说明会先拼回整句再翻译，代码、命令、引用和尾注保持原样；Trending 页的仓库介绍）。
- 游戏：Steam 商店（简介、关于此游戏、近期活动与公告及点开后的活动详情、用户评测）、Steam 新闻页（「查看所有更新」与单篇新闻）、Steam 社区（评测、创意工坊标题/浏览页列表标题/描述/留言、讨论帖）、Nexus Mods（模组标题/列表标题与列表简介/简介/描述/评论、论坛帖子）。

显示方式：

- 长篇正文（Steam「关于此游戏」、活动详情与新闻、创意工坊描述、讨论帖与回复、单篇评测，Nexus 模组描述与简介、论坛帖子，Reddit 帖子与评论、Hacker News 正文与评论、Quora 回答，GitHub 正文与 README，YouTube 移动版视频简介）按段落翻译，每段译文紧跟在该段下方；代码块不翻译，评测里的「评测者的 PC 配置」不翻译。
- 列表里的标题译文显示在标题下方（较小字号，自动换行，最多 3 行，超出部分省略，悬停看完整译文），不会撑乱卡片；卡片被网站复用成别的内容时会自动换成新标题的译文。
- 「翻译标题」开关：控制面板的全局设置和「当前网站」里都可以关闭，关闭后视频/帖子/模组标题和各类列表标题都不翻译，正文和评论照常翻译。

## 控制面板

点击页面右侧的蓝色悬浮球打开（可拖动；不用时半透明，鼠标移上去恢复）。拖到浏览器左右边缘附近松手会自动吸附，大部分藏到边缘外，只露出一道浅色窄边（引擎异常时仍显示橙/红色），鼠标移上去滑出；油猴菜单「重置悬浮球位置」可恢复默认位置。悬浮球外圈表示状态：橙色表示当前引擎不可用、已自动切换，红色表示翻译暂停，灰色表示已关闭翻译。面板自动跟随系统深色/浅色模式，分三个标签页：

- **当前网站**：为这个网站单独选择翻译引擎（可选「跟随全局」或「关闭翻译」），单独设置「不翻译中文」「过滤 url」「显示翻译源」「替换式翻译」「懒翻译」「翻译标题」；下方列出该网站的每个翻译位置，可单独开关并设置显示方式。
- **全局设置**：默认引擎、LLM 翻译配置，以及所有网站共用的选项。
- **网站规则**：树形列表「网站 → 规则 → 翻译位置」，点击网站展开。网站、规则、翻译位置各有开关，关闭网站会同时关闭它下面的所有规则；部分规则开启时网站开关显示为半开状态。首次打开时自动展开当前网站。

设置的优先级是 **翻译位置 > 网站 > 全局**，未单独设置的一项自动沿用上一级。

底部按钮：LLM 设置（跳到「全局设置」里的 LLM 翻译）、重试失败项、清空缓存。

## 功能

- 译文样式：译文显示在原文下方，字色稍淡、字号略小，左侧细竖线标识，引擎名显示为英文小标签（Bing、Google、Youdao、Caiyun、LLM）；替换模式下直接行内替换原文。
- 翻译中提示：请求超过 0.3 秒时，原文末尾显示三个跳动的小圆点（YouTube 首页等列表标题显示在标题下方、译文将出现的位置），颜色跟随原文文字，深色模式下同样清晰；译文出来后自动消失，命中缓存时不显示。系统开启「减少动态效果」时不播放动画。
- 中文识别：中文里夹带的英文单词、代码、命令（如 `npm install`、`TypeScript`）按单词计算，这类中文内容（GitHub 上很常见）不会被当成外文翻译。
- 懒翻译：内容滚动到可视区附近才请求翻译，长页面不会一次性发出大量请求；可在控制面板关闭。
- 设置即时生效：切换引擎、开关网站/选项、修改显示方式后无需刷新页面，多个标签页同步。
- 引擎故障时自动暂停一段时间并静默重试，不会在页面上刷满报错；控制面板的「重试失败项」可立即重新翻译报错内容。

## 翻译引擎

- 免 Key：必应、谷歌、有道（mobile）、彩云小译。谷歌在国内需要代理。
- LLM 翻译：接入你自己的大模型，支持 OpenAI 兼容接口（OpenAI、DeepSeek、通义千问、Kimi、智谱、OpenRouter、硅基流动、Ollama 等）。
- 当前引擎失败时，会自动切换到下一个免 Key 引擎。切换只对当前页面生效，不改保存的选择，可在控制面板里关闭。LLM 翻译不会被自动选作备用，免得悄悄消耗付费额度。

### LLM 翻译设置

在控制面板「全局设置 → LLM 翻译」里配置：

1. **接口地址**：填服务商的 OpenAI 兼容地址，可以只填域名、填到 `/v1`，或直接粘贴完整的 `/chat/completions` 地址，脚本会自动整理。例如 `https://api.deepseek.com`、`https://dashscope.aliyuncs.com/compatible-mode/v1`、`https://openrouter.ai/api/v1`、`http://localhost:11434`（Ollama）。
2. **API Key**：本地模型可留空。Key 只保存在 Tampermonkey 的脚本存储里，只发给你填的接口地址。
3. **模型**：填好地址和 Key 后自动获取模型列表（已过滤掉向量、语音、绘图等非对话模型）。模型框可直接输入搜索，支持模糊匹配（如 `gpt4o` 能找到 `gpt-4o-mini`，`ds chat` 能找到 `deepseek-chat`），↑↓ 选择、回车确认；列表里没有的模型可直接输入名称后回车使用。
4. **提供商选项**：一段 JSON，原样合并进请求体，用来关闭思考、设置温度等。各家写法不一样，下方给了常用模板，点一下直接填入；按接口地址和模型名推荐的模板会标「推荐」：
   - OpenAI（GPT-5、o 系列）：`{"reasoning_effort": "minimal"}`
   - Gemini：`{"reasoning_effort": "none"}`
   - Claude、DeepSeek、智谱 GLM、火山方舟豆包：`{"thinking": {"type": "disabled"}}`
   - 阿里百炼 Qwen3：`{"enable_thinking": false}`
   - OpenRouter：`{"reasoning": {"enabled": false}}`
   - vLLM、SGLang 自建：`{"chat_template_kwargs": {"enable_thinking": false}}`

   留空就不发送额外参数，由模型自己决定。`model`、`messages`、`stream` 由脚本控制，不能填。接口不接受这些选项（HTTP 400）时，自动不带选项重发，并记下来这个模型以后不再发送；改了选项或换了模型会重新尝试。`deepseek-reasoner` 这类推理专用模型的思考关不掉，追求速度请换非思考版本（如 `deepseek-chat`）。
5. **测试**：选好模型或改了提供商选项后自动测试连接，显示用时、实际发送的选项，以及模型是否仍在思考（按返回的推理 token 数或思考内容判断）。

说明：

- 第一次请求自定义的接口地址时，Tampermonkey 会弹窗询问是否允许跨域访问该域名，选「总是允许此域名」即可。
- 多条内容会合成一次请求（JSON 数组），模型没按格式返回时自动改为逐条翻译。
- 请求不带工具定义（`tools`），不会触发工具调用。格式说明固定放在 system 消息里，更容易命中接口的提示词缓存（DeepSeek 等会自动缓存）。
- 模型不思考时，按原文长度设置输出上限（`max_tokens`，gpt-5/o 系列用 `max_completion_tokens`），防止失控输出。被截断或接口不认这个参数时，自动去掉上限重发。
- 换模型后不沿用旧模型的缓存译文。
- 速度：每批最多 4 段、最多 6 批同时请求，可视区内的内容优先；先完成的段落先显示，不用等整页翻完。遇到限流（HTTP 429）会自动把并发减半，按服务要求的时间（Retry-After，没有则 4/8/12/16 秒）暂停发出新请求，再按新的并发重试受影响的批次，连续成功后逐步恢复；同一批重试 4 次后仍被限流才暂停 15 秒并提示；切换引擎或点「重试失败项」会恢复并发。本地模型（Ollama 等）会在服务端排队，并发多了也不会报错。
- LLM 翻译出错时不会自动换成其他引擎（避免把内容发给你没选的服务）：Key 无效、地址或模型名错误（401/403/404）直接提示原因并暂停，不反复重试；单批内容被拒（400，如内容审核、过长）只影响这一批。
- 接口地址是 http 的远程服务器时，面板会提醒 Key 会明文传输。API Key 建议直接粘贴，不要逐字输入。

## 注意

- 脚本更新后请刷新已打开的页面，没刷新的页面还在运行旧版本。
- 翻译缓存存在当前标签页的 `sessionStorage` 里，关闭标签页即清空。
- 不翻译 YouTube CC 字幕：脚本无法稳定读取完整字幕轨，效果不可靠。需要双语字幕请使用专门的扩展（如沉浸式翻译、Language Reactor），只需要中文字幕可用 YouTube 自带的「字幕 → 自动翻译 → 中文」。
- 直播聊天（YouTube、Twitch）每 10 秒最多翻译 30 条消息：消息刷得太快时只翻译最新的，来不及翻译的旧消息直接跳过，避免触发免费接口限流；不需要时可在控制面板关掉对应选项。

## 反馈

- 遇到问题请在 [Issues](https://github.com/LINKKDON/glossa/issues/new/choose) 选择「问题反馈」，附上页面地址、使用的引擎和截图。
- 想支持新网站、或某处内容没有翻译，请选择「网站 / 翻译位置请求」。
- 每个版本的改动见 [CHANGELOG.md](https://github.com/LINKKDON/glossa/blob/main/CHANGELOG.md)，也可以在 [Releases](https://github.com/LINKKDON/glossa/releases) 查看。

## 隐私

- Glossa 没有自己的服务器，不收集、不上传任何使用数据。
- 需要翻译的网页文字会直接从你的浏览器发送给你选择的翻译服务（必应、谷歌、有道、彩云小译，或你配置的 LLM 接口），由这些服务按各自的隐私政策处理。请不要用它翻译你不希望发送给第三方的内容；对某个网站有顾虑时，可以在控制面板里对该网站「关闭翻译」。
- 设置和 API Key 只保存在本机 Tampermonkey 的脚本存储里；Key 只会发给你填写的接口地址。

## 免责声明

- 本项目是个人开源项目，与 Microsoft（必应）、Google、网易有道、彩云科技，以及脚本支持的任何网站（X、YouTube、Reddit、GitHub、Steam、Nexus Mods 等）均无关联，也未获得它们的认可或授权。文中提到的名称和商标归各自所有者所有。
- 免 Key 引擎使用的是这些服务面向网页的公开接口，并非正式开放的 API，可能随时变更、限流或停止服务，也可能受其服务条款约束。请自行判断并遵守相关服务条款和所在地的法律法规。
- 机器翻译和大模型翻译都可能不准确、不完整，甚至曲解原意，译文仅供参考，重要内容请以原文为准。
- 使用 LLM 翻译产生的费用由你和你选择的服务商结算，请留意用量。
- 本软件按「原样」提供，不附带任何明示或暗示的保证；因使用本软件造成的任何直接或间接损失，作者不承担责任。详见 [LICENSE](https://github.com/LINKKDON/glossa/blob/main/LICENSE)。

## 开源协议

本项目以 [MIT 协议](https://github.com/LINKKDON/glossa/blob/main/LICENSE) 开源：可以自由使用、复制、修改、合并、发布、分发、再授权和销售，只需在副本中保留版权声明和许可声明。
