# scripts

个人通用脚本仓库：浏览器用户脚本（Tampermonkey）、Shadowrocket / Surge 模块，以及其他小工具脚本。每个脚本的详细说明放在 `docs/` 下。

## 脚本一览

| 脚本 | 类型 | 说明 | 文档 |
|---|---|---|---|
| [`userscripts/translator.user.js`](userscripts/translator.user.js) | 用户脚本 | 翻译机（修复版）：把社交、社区、游戏站的内容翻译成中文 | [docs/translator.md](docs/translator.md) |
| [`userscripts/poe2-trade-zh.user.js`](userscripts/poe2-trade-zh.user.js) | 用户脚本 | POE2 国际服市集汉化（繁体），支持中文输入反查英文词条 | [docs/poe2-trade-zh.md](docs/poe2-trade-zh.md) |
| [`spotify.sgmodule`](spotify.sgmodule) / [`spotify-raw.sgmodule`](spotify-raw.sgmodule) | Shadowrocket / Surge 模块 | Spotify 去广告、恢复完整列表、账户页显示 Premium | [docs/spotify.md](docs/spotify.md) |
| [`js/spotify-sr.js`](js/spotify-sr.js) | 模块脚本 | Spotify 模块用的单文件脚本 | [docs/spotify.md](docs/spotify.md) |

## 目录结构

```
scripts/
├── userscripts/   浏览器用户脚本（*.user.js）
├── js/            Shadowrocket / Surge 模块调用的脚本
├── *.sgmodule     Shadowrocket / Surge 模块
└── docs/          各脚本的详细说明
```

## 用户脚本安装

装好 Tampermonkey 后，在浏览器打开脚本的 raw 地址即可安装：

```
https://raw.githubusercontent.com/LINKKDON/scripts/main/userscripts/<脚本文件名>
```

脚本头部的 `@updateURL` / `@downloadURL` 指向同一地址，Tampermonkey 会按设置的间隔自动检查更新。**推送新版本时必须提高 `@version`**，否则不会被识别为更新。

## 新增脚本

1. 脚本放进对应目录：用户脚本放 `userscripts/`，模块脚本放 `js/`，模块文件放根目录。
2. 在 `docs/` 下新建一份说明文档。
3. 在上面的「脚本一览」表里加一行。
