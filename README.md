# 汽水音乐自动看广告领 VIP（AutoJs6 本机自动化方案）

本项目通过安卓开源无障碍自动化引擎 **AutoJs6**，在手机本机实现「一键桌面快捷方式 → 自动打开汽水音乐 → 自动静音观看激励广告 → 精准识别领取成功并关闭 → 看满次数后自动退出」的全自动流程，完全脱离电脑与无线调试运行。

---

## 1. 目录结构

```text
qishui_auto/
├── README.md                                  # 本文档（架构、逆向控件数据、截图、踩坑与二次开发指南）
├── 汽水音乐看广告领VIP.js                      # 正式脚本（同步部署于手机 /sdcard/脚本/汽水音乐看广告领VIP.js）
├── autojs6-v6.8.1-arm64-v8a-8ece262d.apk      # AutoJs6 v6.8.1 安装包（适配 Android 17 / targetSdk 37）
├── tools/
│   └── dump_ui.js                             # 无障碍控件树抓取脚本（汽水音乐后续改版时用于重新采集节点）
├── logs/
│   └── sample_run_2026-12-26.log              # 实测 3/3 静音看满并自动退出的完整运行日志样本
└── docs/
    └── screenshots/                           # 开发调试全链路真实截图（01 ~ 10）
```

---

## 2. 实测环境信息

| 项目 | 实测值 |
| --- | --- |
| 手机型号 | REDMI Turbo 4 Pro（代号 `onyx`，型号 `25053RT47C`） |
| 操作系统 | Android 17（API `37`） / Xiaomi HyperOS `OS4.0.4.0.XOLCNXM` |
| 屏幕分辨率 / ABI | `1280 x 2772` / `arm64-v8a` |
| 目标应用 | 汽水音乐 `com.luna.music`，版本 `22.2.0`（`versionCode=100222030`，`targetSdk=30`） |
| 主入口 Activity | `com.luna.music/com.luna.biz.main.main.MainActivity` |
| 自动化引擎 | AutoJs6 `v6.8.1`（`org.autojs.autojs6`，`versionCode=7732`，`targetSdk=37`，源自 `SuperMonster003/AutoJs6`） |
| 手机脚本路径 | `/sdcard/脚本/汽水音乐看广告领VIP.js` |
| 手机运行日志 | `/sdcard/脚本/qishui_last_run.log` |

---

## 3. 核心状态机与执行流程

```mermaid
flowchart TD
    A["点击桌面快捷方式<br/>防多开去重 + 校验无障碍"] --> B["启动 com.luna.music"]
    B --> C{"当前界面"}
    C -- "AdActivity (开屏广告)" --> C1["点击 跳过 (id/dsa)"] --> C
    C -- "AnimatedCommercialSheetDialog<br/>(冷启动 VIP 弹窗)" --> D{"desc 是否含<br/>第1天VIP + 已领取?"}
    D -- "是且 CLAIM_DAY2_VIP=false" --> Z["按返回关弹窗，结束提示"]
    D -- "否" --> D1["按 desc 第N个 动态设目标数<br/>点击底部第一个全宽按钮 去看视频"] --> E
    C -- "MainActivity (无启动弹窗)" --> M1["切到底部 音乐 Tab<br/>点击屏幕内可见 免费听"] --> E
    C -- "ExcitingVideoActivity" --> E["进入单条激励广告循环"]
    E --> E1["点击左上角 广告|🔊 喇叭静音<br/>(Rect 219,155 - 278,259)"]
    E1 --> E2["轮询顶部栏几何特征<br/>反馈右移至 left≥0.54W 且倒计时图标消失<br/>(连续 2 次确认 / 60s 超时兜底)"]
    E2 --> E3["点击右上角关闭 X<br/>(Rect 1161,192 - 1187,218)"]
    E3 --> F{"弹出续看/挽留居中卡片?<br/>(白卡 + 下方居中圆形 X)"}
    F -- "completedAds < targetAds" --> F1["点击卡片 72.5% 处 领取奖励"] --> E
    F -- "completedAds >= targetAds" --> F2["点击卡片 89% 处 坚持退出"] --> G["收尾关闭残留弹窗<br/>震动提示完成"]
```

---

## 4. 界面逆向与控件树指纹（汽水音乐 v22.2.0）

> **核心结论**：汽水音乐的 VIP 底部弹窗与激励视频广告页均基于 **ByteDance Lynx** 渲染，大量按钮和倒计时文本**不会暴露 `text` / `desc` 且 `clickable=false`**，因此必须结合**节点 `desc` 关键字 + 相对屏幕比例几何特征**进行识别（不要依赖 `text("去看视频")` 或 `text("领取成功")`）。

### 4.1 开屏广告（`com.luna.biz.ad.view.container.AdActivity`）

| 元素 | 识别方式 | 实测坐标（`1280x2772`） |
| --- | --- | --- |
| 跳过按钮 | `id="com.luna.music:id/dsa"` / `textStartsWith("跳过")` | `(1000, 212, 1202, 297)` |

---

### 4.2 冷启动 VIP 底部弹窗（`com.luna.biz.hybrid.dialog.AnimatedCommercialSheetDialog`）

| 状态 | 关键节点特征 | 实测坐标（`1280x2772`） | 说明 |
| --- | --- | --- | --- |
| 弹窗容器 | `FrameLayout` `id="com.luna.music:id/f-"` | `(0, 1071, 1280, 2619)` | Lynx 根节点 |
| 未领完卡片 | `ViewGroup` `desc="+60分钟"`, `desc="第1个"`, `desc="1天VIP"`, `desc="第2个"` | `(279,1756)..(1032,1909)` | 正则 `/^第(\d+)个$/` 可动态得出当天需要看的广告总数（2 或 3） |
| 已领完卡片 | `ViewGroup` `desc="第1天VIP"`, `desc="已领取"`, `desc="第2天VIP"`, `desc="再看2个提前领"` | `(189,1756)..(1047,1909)` | 据此判定今日 VIP 已领完，避免死循环刷第 2 天 |
| 绿色「去看视频」按钮 | 无 text/desc 的 `ViewGroup`，宽 ≥ `0.70W`，高 `0.04H~0.085H`，底部两按钮中**靠上**的那个 | `(78, 2203, 1202, 2359)` | 中心 `(640, 2281)`；兜底比例 `(0.5W, 0.823H)` |
| 灰色「1元开会员 / 无损音质」按钮 | 同尺寸 `ViewGroup`，位于下方（**不要点**） | `(78, 2411, 1202, 2567)` | 仅作位置对照 |

---

### 4.3 主界面备用入口（`com.luna.biz.main.main.MainActivity`）

当应用热启动未自动弹出 VIP 底部弹窗时，走播放页「免费听」入口：

| 元素 | 识别方式 | 实测坐标（`1280x2772`） | 注意事项 |
| --- | --- | --- | --- |
| 底部「音乐」Tab | `id="com.luna.music:id/navigation_tab_play"` | `(512, 2411, 768, 2567)` | 确保先切回播放页 |
| 底部「我的」Tab | `id="com.luna.music:id/navigation_tab_me"` | `(1024, 2411, 1280, 2567)` | 可在个人页看到绿色 `VIP` 标识 |
| 「免费听」按钮 | `id="com.luna.music:id/vs"` / `textContains("免费听")` | `(898, 2165, 1017, 2214)` | **关键**：列表会预加载上下首歌曲导致匹配到 3 个节点（含 `bottom=-405` / `top=4784` 的离屏节点），必须过滤 `top > 0.10H && bottom < 0.90H`！点击后直接进入 `ExcitingVideoActivity` |

---

### 4.4 激励视频广告页（`com.ss.android.excitingvideo.ExcitingVideoActivity`）

实测不同广告时长在 **20 秒 ~ 40 秒** 之间。顶部栏（`y ∈ [0.035H, 0.135H]`）在**倒计时中**与**领取成功**两个状态有完全稳定的几何跳变：

| 元素 | 倒计时播放中（`XX秒后可领取奖励 X`） | 倒计时结束（`领取成功 X`） | 脚本判定逻辑 |
| --- | --- | --- | --- |
| 左上角静音喇叭 | `ImageView` `(219, 155, 278, 259)` | `ImageView` `(219, 155, 278, 259)` | `left ∈ [0.08W, 0.35W]`，每条广告开播点击一次中心 `(248, 207)` |
| 「反馈」胶囊 | `ViewGroup` `left ≈ 534~552`（`≈0.42W`），`(538, 153, 668, 257)` | **右移 +218px** 至 `(756, 153, 886, 257)`（`left ≥ 0.54W`） | 核心完成信号 #1 |
| 倒计时小音符图标 | `ImageView` `(748, 182, 794, 228)`（**存在**） | **完全消失** | 核心完成信号 #2（`!hasMusicIcon`） |
| 右侧奖励胶囊 | `ViewGroup` `(725, 153, 1228, 257)`（宽 ≈ `500px`） | **缩窄**至 `(938, 153, 1228, 257)`（宽 `290px`，`left ≥ 0.68W`） | 核心完成信号 #3 |
| 右上角关闭 `X` | `ImageView` `(1161, 192, 1187, 218)` | `ImageView` `(1161, 192, 1187, 218)` | 连续 2 次确认完成（间隔 2s，且 `elapsed ≥ 10s`）后点击中心 `(1174, 205)` |

---

### 4.5 关闭广告后的续看/挽留弹窗（位于 `ExcitingVideoActivity` 内）

点击右上角 `X` 后，若还可继续观看（如「再看1个视频得 1天VIP」或「再看2个视频提前得 第2天VIP」），会在广告页上方叠加一个居中 Lynx 卡片：

| 元素 | 识别特征 | 实测坐标（`1280x2772`） |
| --- | --- | --- |
| 居中白卡 | `ViewGroup`，水平居中，宽 `0.55W~0.85W`，高 `0.25H~0.50H` | `(201, 782, 1079, 1796)`（宽 `878`，高 `1014`） |
| 卡片下方圆形 `X`（指纹） | 正方形 `ImageView`，水平居中，紧贴卡片底部下方 | `(575, 1861, 705, 1991)`（`130x130`） |
| 绿色「领取奖励」按钮 | 卡片纵深 `72.5%` 处 | `(640, 1517)` — 未看满目标次数时点击 |
| 灰色「坚持退出」文字 | 卡片纵深 `89.0%` 处 | `(640, 1684)` — 看满目标次数后点击退出 |

---

## 5. 开发全链路截图档案

| 序号 | 阶段说明 | 截图 |
| --- | --- | --- |
| 01 | 冷启动 VIP 底部弹窗（看 2 个视频得 1 天 VIP → 去看视频） | ![01](docs/screenshots/01_vip_sheet_initial.jpg) |
| 02 | 安装 AutoJs6 后实测抓树时的 VIP 弹窗界面 | ![02](docs/screenshots/02_vip_sheet_with_autojs.jpg) |
| 03 | 第 1 条激励广告播放中（顶部「广告\|🔊」「反馈」「36秒后可领取奖励 X」） | ![03](docs/screenshots/03_ad1_playing_36s.jpg) |
| 04 | 第 1 条激励广告倒计时剩余 01 秒（顶部栏仍未位移） | ![04](docs/screenshots/04_ad1_countdown_01s.jpg) |
| 05 | 倒计时结束进入「领取成功 X」（反馈胶囊明显右移、音符图标消失；顶部同时记录了无线调试通知横幅遮挡现象） | ![05](docs/screenshots/05_ad1_reward_ready.jpg) |
| 06 | 点击 X 后弹出的续看弹窗「再看1个视频得 1天VIP / 领取奖励 / 坚持退出」 | ![06](docs/screenshots/06_ad1_continuation_modal.jpg) |
| 07 | 点击「领取奖励」后进入第 2 条激励广告（20 秒短广告，倒计时 14 秒） | ![07](docs/screenshots/07_ad2_playing_14s.jpg) |
| 08 | 第 2 条广告关闭后弹出「再看2个视频提前得 第2天VIP」（此时点「坚持退出」） | ![08](docs/screenshots/08_ad2_day2_modal.jpg) |
| 09 | 退出广告回到弹窗，确认 `第1天VIP 已领取` | ![09](docs/screenshots/09_vip_sheet_claimed.jpg) |
| 10 | 「我的」页面实测验证绿色 `VIP` 标识已生效 | ![10](docs/screenshots/10_me_tab_vip_active.jpg) |

---

## 6. HyperOS / Android 17 权限清单与踩坑记录

### 必须开启的手机权限（AutoJs6）
1. **无障碍服务**：设置 → 无障碍 → 已下载的应用 → 开启 `AutoJs6`。
2. **所有文件访问权限**：`MANAGE_EXTERNAL_STORAGE`（读写 `/sdcard/脚本/`）。
3. **后台弹出界面**（`MIUIOP 10021`）：应用信息 → 权限管理 → **始终允许**（不开启会导致桌面快捷方式运行脚本时 `app.launch("com.luna.music")` 被系统静默拦截）。
4. **桌面快捷方式**（`MIUIOP 10017`）：应用信息 → 权限管理 → **始终允许**。
5. **后台防杀保活**：应用信息 → 开启 **自启动** + 省电策略设为 **无限制**。

### 开发过程中踩过的坑（避免复踩）
1. **小米默认禁止 ADB 模拟输入**：`persist.security.adbinput=0` 时 `adb shell input` 直接抛 `SecurityException: INJECT_EVENTS`。改用本机 AutoJs6 无障碍服务后无需开启「USB调试（安全设置）」。
2. **`uiautomator dump` 在播放页超时**：汽水音乐主界面动画持续刷新导致 `adb shell uiautomator dump` 报 `ERROR: could not get idle state.`；使用 AutoJs6 无障碍 `selector().find()`（见 `tools/dump_ui.js`）可秒级实时抓取。
3. **HyperOS 改权限 / 后台冻结会关闭无障碍服务**：在系统权限页修改权限或触发 `SmartPower` / `freezeUid` 后，`enabled_accessibility_services` 会被重置为 `null`，导致只写 `auto.waitFor()` 时多次点击快捷方式会在后台堆叠卡死线程。已在脚本中加入 `stopDuplicateInstances()` 去重与 `auto.service` 显式中文提醒。
4. **`device.setMusicVolume(0)` 权限异常**：AutoJs6 封装的 `device.setMusicVolume()` 会校验 `WRITE_SETTINGS` 抛 `SecurityException`（原生 `AudioManager.setStreamVolume` 无需此权限）；且最终按需求采用点击广告内左上角静音喇叭，完全不干扰系统媒体音量。
5. **ADB 无线调试横幅遮挡**：每次新会话 `adb connect` 都会在屏幕顶部弹出数秒「已连接到无线调试」横幅，恰好覆盖 `y=205` 的广告关闭 `X`；远程调试若要点击顶部区域，需等待横幅消失（约 6~7 秒）。脱离电脑正常使用时无此问题。

---

## 7. 配置项与二次开发速查

### 脚本顶部配置项（`汽水音乐看广告领VIP.js`）

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `DEFAULT_TARGET_ADS` | `3` | 无启动弹窗时默认观看的广告条数（有启动弹窗时自动按弹窗步数覆盖） |
| `AUTO_MUTE_AD` | `true` | 是否在广告开播后自动点击左上角静音按钮 |
| `MUTE_EACH_AD` | `true` | `true` = 每条广告都点一次静音；若后续广告会记住静音状态导致被取消静音，改为 `false` |
| `CLAIM_DAY2_VIP` | `false` | 领完今日 `第1天VIP` 后是否继续看“提前领第2天VIP”的广告 |
| `MAX_SINGLE_AD_SEC` | `60` | 单条广告最大等待超时（兜底强制关闭） |
| `MIN_SINGLE_AD_SEC` | `10` | 单条广告最短观看时间（防止刚加载误判） |
| `MAX_TOTAL_SEC` | `360` | 全局最长运行时间（防死循环） |

### 常用 ADB 开发维护命令（Windows PowerShell）

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$dev = "<手机局域网IP>:<无线调试端口>"

# 1. 连接手机（同一台电脑配对一次后无需再 pair，仅端口变化时改端口）
& $adb connect $dev

# 2. 推送修改后的正式脚本到手机（桌面快捷方式自动指向此文件，无需重建）
& $adb -s $dev push ".\汽水音乐看广告领VIP.js" "/sdcard/脚本/汽水音乐看广告领VIP.js"

# 3. 远程触发运行脚本
& $adb -s $dev shell am start -a android.intent.action.VIEW `
    -d "file:///sdcard/脚本/汽水音乐看广告领VIP.js" `
    -t "application/x-javascript" `
    -n org.autojs.autojs6/org.autojs.autojs.external.open.RunIntentActivity

# 4. 查看最近一次运行日志
& $adb -s $dev shell "cat /sdcard/脚本/qishui_last_run.log"

# 5. 汽水音乐改版时：抓取当前界面全部无障碍控件树
& $adb -s $dev push ".\tools\dump_ui.js" /sdcard/Download/dump_ui.js
& $adb -s $dev shell am start -a android.intent.action.VIEW `
    -d "file:///sdcard/Download/dump_ui.js" `
    -t "application/x-javascript" `
    -n org.autojs.autojs6/org.autojs.autojs.external.open.RunIntentActivity
Start-Sleep -Seconds 3
& $adb -s $dev pull /sdcard/Download/ui_dump.txt ".\ui_dump.txt"

# 6. 检查 AutoJs6 无障碍与小米权限状态
& $adb -s $dev shell settings get secure enabled_accessibility_services
& $adb -s $dev shell appops get org.autojs.autojs6
```

### 实测运行日志参考
完整的 3/3 静音跑通日志已保存在 [logs/sample_run_2026-12-26.log](logs/sample_run_2026-12-26.log)（实测耗时约 2 分 40 秒，3 条广告均自动静音并精准识别 `feedbackShifted:756` 关闭，最终确认今日 VIP 已领取并退出）。
