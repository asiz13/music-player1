# 六日

六日是一个以 **MusicFree 音源插件**为基础的个人音乐播放器。音源能力来自开源项目 [MusicFree](https://github.com/maotoumao/MusicFree)，这个项目在其思路上接入搜索、歌单和播放流程，并针对自己的使用习惯做了界面与 Android 功能扩展。

项目为自用而做，公开出来方便自己在不同设备上安装和更新。它没有排行榜功能，核心只有 **搜索 + 歌单**。

## 下载

GitHub Pages 提供三个入口：PC 端、Android 端和网页版。

- GitHub Pages：<https://asiz13.github.io/music-player1/>
- 网页版主界面：<https://asiz13.github.io/music-player1/app/>
- GitHub 仓库：<https://github.com/asiz13/music-player1>
- 最新发布：<https://github.com/asiz13/music-player1/releases/latest>

PC 安装包分别由 Windows、macOS 和 Linux 的 GitHub Actions 原生构建：

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Windows | `SixDays-Windows-x64-Setup.exe` | 64 位安装版，另有免安装版 |
| macOS | `SixDays-macOS-universal.dmg` | Universal，兼容 Apple 芯片与 Intel |
| Linux | `SixDays-Linux-x86_64.AppImage` | x86_64 AppImage，也提供 `.deb` |
| Android | `SixDays-Android.apk` | Android 8.0+ |

网页版不需要安装，打开后直接进入六日音乐主界面。

## 功能

- MusicFree 音源插件导入、链接导入、音源切换，以及“更新全部”联网热更新
- 在线音源链路：QQ 音乐官方公开搜索 + vkey 取链、网易云公开搜索 + GD 公开镜像无损（全局串行、6 分钟短缓存、429/503 退避，失败回落官方 320K / 128K）
- 首播分层：先拿到可播放流立即开播，再在后台补齐最高音质、歌词和完整元数据；已知播放地址带缓存并预解析后续歌曲
- 在线与本地歌曲统一切换来源，支持保留歌单原位置；收藏与歌单中的失效歌曲可强制刷新并匹配公开备用音源
- 在线音乐搜索，没有排行榜
- 新建、导入、导出和整理个人歌单
- 按进入歌单时间排序，本地歌曲按下载或导入时间排序
- 返回主页时定位当前歌曲所在歌单、页码和高亮位置
- 网易云音乐、QQ 音乐、酷我、JOOX 歌单链接或 ID 导入，MusicFree 音源榜单导入，以及 JSON 歌单导入/导出
- 本地音频和歌词导入、顺序播放、循环播放和播放队列
- 本地加密音乐在设备内解密导入：NCM、QMC v1/v2（含内嵌 EKey 或无内嵌 EKey 时手动填写 EKey）、KGM/KGMA/VPR、KWM；KGG v5 仍需客户端密钥库，暂不支持
- 唱碟与回忆两种播放器视觉模式；回忆模式按左右等宽布局，左侧歌词、右侧照片或当前封面
- 渐变配色：色相环调色、1-7 色自由组合（1 色即纯色背景），液态玻璃与毛玻璃界面样式
- 可开关的雨滴演化、雨滴密度、底层细雨和播放器背景效果
- 可开关的雨滴演化、雨滴密度、底层细雨和播放器背景效果
- Android 后台播放、通知栏歌词、悬浮歌词、睡眠定时
- Android 已下载歌曲可裁剪并设为系统来电铃声

### 关于来电铃声

铃声只保存在设置它的手机上，属于本机系统来电铃声，不会随通话发送出去：

- 别人给你打电话时，铃声只在你的手机上播放，电话另一端听不到。
- 你给他人打电话时，这个来电铃声也不会被播放或传给对方。
- 片段会发布到系统 `Ringtones` 目录的 MediaStore 音频项，不依赖应用缓存或临时文件授权；设置后会回读默认铃声并检查系统默认入口能否解码。
- 铃声是从本地歌曲裁剪出的独立音频文件，原歌曲不会修改；由系统根据 `Ringtones` 目录识别，不再强制写入只读的铃声分类字段。
- 为生成的铃声副本向本机可识别的系统联系人 Provider、电话、来电界面及铃声选择器定向授予只读 URI 权限，启动、开机解锁及升级后恢复；不读取或批量修改联系人，也不覆盖联系人原有的专属铃声。
- 厂商私有组件、工作资料及双卡独立铃声仍受 ROM 权限策略限制，不能保证所有机型完全一致，需要在目标手机上验证联系人与陌生来电。
- 系统限制自动应用时，会打开系统铃声选择器并预选新铃声；取消或未确认应用时不会提示成功，也不会删除旧副本。没有可用选择器的机型仍会保留已生成文件，供系统设置中选择。
- 删除歌曲或铃声副本后，已经写入系统设置中的铃声可能需要到手机设置里重新选择。

## MusicFree 与版权说明

本项目不是 MusicFree 官方客户端。MusicFree 插件来自 [maotoumao/MusicFree](https://github.com/maotoumao/MusicFree)，插件可用性、搜索接口和播放地址取决于第三方音源及其服务状态。

请仅保存和使用你有权访问、下载或备份的音乐。仓库不托管音乐资源，也不保证任何第三方音源长期可用。

## 本地运行

需要 Node.js 22 或更高版本。

```powershell
npm install
npm run web:serve
```

浏览器打开终端输出的本地地址即可。也可以直接打开根目录的 `index.html`。

### 本地加密音乐

本地音乐导入支持网易云 `.ncm`、QQ 音乐 QMC v1/v2（`.mflac`、`.mgg`、`.qmcflac`、`.tkm`、`.bkc*` 等）、酷狗 `.kgm` / `.kgma` / `.vpr` 以及酷我 `.kwm`。解密全部在设备内完成；较新的 QQ 音乐文件如果不含内嵌密钥，需要在设置中填写自己的 EKey 后再导入。酷狗 KGG（v5）需要客户端密钥库，暂不支持。

### PC 开发与打包

```powershell
npm run desktop:dev
npm run desktop:build:win
```

发布包输出到 `release/`。macOS 和 Linux 包请在对应系统构建，或推送 `v*` 标签让 GitHub Actions 自动构建三个平台。

### Android

需要 JDK 21、Android SDK Platform 36 和 Android build tools。

```powershell
npm install
$env:JAVA_HOME = "你的 JDK 21 路径"
$env:ANDROID_HOME = "你的 Android SDK 路径"
npm run android:apk
```

APK 输出到 `android/app/build/outputs/apk/release/app-release.apk`，
并自动复制为 `release/SixDays-Android.apk`。

Android 的 debug、release、本地打包和 GitHub Actions 共用
`android/keystore/six-days.jks`，避免每次构建使用不同的临时 debug key。
仓库为公开项目，这个自用构建密钥也随仓库公开，请不要把它用于需要保护私钥的分发场景。
从旧版临时签名 APK 切换到统一签名时，需要先卸载旧版一次，之后再覆盖安装即可正常升级。

## GitHub Actions

- `.github/workflows/pages.yml`：构建 GitHub Pages，首页提供 PC、Android、网页版三个入口，网页版位于 `/app/`。
- `.github/workflows/release.yml`：推送 `v*` 标签后，在 Windows、macOS、Linux 和 Android 环境分别构建，并把安装包上传到 GitHub Release。

发布新版本示例：

```powershell
git tag v1.4.6
git push origin v1.4.6
```

## 目录

- `index.html`：音乐主界面
- `css/`、`js/`：界面样式和应用逻辑
- `vendor/`、`musicfree-*.js`：MusicFree 运行时与音源目录
- `electron/`：PC 客户端入口
- `android/`：Android Capacitor 工程
- `site/`：GitHub Pages 下载入口页
- `scripts/build-pages.mjs`：组装 GitHub Pages 站点和网页版

## 许可证

原始上游项目的 Apache-2.0 许可证保留在 [LICENSE](LICENSE) 中。MusicFree 及第三方音源插件遵循各自项目的许可与使用条款。
