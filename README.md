# js

Shadowrocket / Surge 用的脚本与模块集合。

## 文件

| 路径 | 说明 |
|---|---|
| `js/spotify-sr.js` | Spotify 单文件脚本（protobufjs bundle + schema + 请求/响应双阶段逻辑） |
| `spotify.sgmodule` | Shadowrocket 模块，引用上面的脚本 |

## Spotify

### 功能

- 去播放广告
- 恢复歌手 / 专辑完整列表（`platform=iphone` 改 `ipad`）
- 去随机播放
- 账户属性改写：`type=premium`、`ads=false`、`on-demand=true`、`unrestricted=true`、`player-license=premium`
- 账户页 Free → Premium（`identity/v3/user/username` JSON 改写）
- 进度条可拖动

### 相对上游的两处关键修改

1. **删掉 `streaming-rules` 的空字符串覆盖**。上游 `spotify-proto.js` 里有 `set("streaming-rules", { stringValue: "" })`，空串会让客户端解析不到流媒体规则、回退 Free 默认限制（禁 seek）。删除后保留服务端原值。
2. **新增 `identity/v3/user/username` 响应改写**。这是账户页显示 Free/Premium 的数据来源，上游完全没处理。

### 使用方法

```
https://cdn.jsdelivr.net/gh/LINKKDON/scripts@main/spotify.sgmodule
```

导入 Shadowrocket 后必须确认：

- 模块已启用
- HTTPS 解密（MITM）已开
- 根证书已安装并在「证书信任设置」里信任
- Spotify 的流量确实走代理

### 生效时机

`bootstrap/v1/bootstrap` 只在 App **冷启动**时请求一次，之后走客户端缓存。所以改完脚本后必须真正冷启动才能看到效果——上滑杀 App 不够（Spotify 挂后台音频，iOS 会保活进程），最可靠的是重启手机。

### 更新脚本后

jsDelivr 有 12 小时缓存，推完要 purge：

```
https://purge.jsdelivr.net/gh/LINKKDON/scripts@main/js/spotify-sr.js
```

## 说明

脚本会改写 `*.spclient.spotify.com` 的响应体，属于本地 MITM 改写，仅影响本机客户端表现。服务端若按账号做标记（强制登出等），本地改写无法绕过。
