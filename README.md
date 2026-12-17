# scripts

个人通用脚本仓库，目前只收录一个浏览器用户脚本（Tampermonkey）。每个脚本的详细说明放在 `docs/` 下。

## 脚本一览

| 脚本 | 类型 | 说明 | 文档 |
|---|---|---|---|
| [`userscripts/poe2-trade-zh.user.js`](userscripts/poe2-trade-zh.user.js) | 用户脚本 | POE2 国际服市集汉化（繁体），支持中文输入反查英文词条 | [docs/poe2-trade-zh.md](docs/poe2-trade-zh.md) |

## 目录结构

```
scripts/
├── userscripts/   浏览器用户脚本（*.user.js）
└── docs/          各脚本的详细说明
```

## 用户脚本安装

装好 Tampermonkey 后，在浏览器打开脚本的 raw 地址即可安装：

```
https://raw.githubusercontent.com/LINKKDON/scripts/main/userscripts/<脚本文件名>
```

脚本头部的 `@updateURL` / `@downloadURL` 指向同一地址，Tampermonkey 会按设置的间隔自动检查更新。**推送新版本时必须提高 `@version`**，否则不会被识别为更新。

## 新增脚本

1. 脚本放进 `userscripts/`。
2. 在 `docs/` 下新建一份说明文档。
3. 在上面的「脚本一览」表里加一行。

## 说明

之前收录的翻译机和 Spotify 模块已移除，仍可在 git 历史里找到（提交 `eafb340` 之前）。
