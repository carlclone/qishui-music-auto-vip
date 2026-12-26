/**
 * 汽水音乐自动看广告领 VIP 脚本（适配 AutoJs6 / Android 17 / 汽水音乐 v22.2.0）
 *
 * 使用方式：
 * 1. 在 AutoJs6 中为此脚本创建「桌面快捷方式」。
 * 2. 每天想领免费听 / 1 天 VIP 时，点击桌面图标即可自动完成。
 * 3. 运行中按「音量下键」可随时紧急停止脚本。
 */

"use strict";

// ==================== 可按需调整的配置 ====================
var CONFIG = {
    // 默认最多观看广告数（如果弹窗明确显示“看2个视频”会自动按弹窗次数设为 2；显示 3 个则自动设为 3）
    DEFAULT_TARGET_ADS: 3,
    // 是否自动点击广告左上角的静音按钮（不改系统音量）
    AUTO_MUTE_AD: true,
    // true=每条广告开播都点一次左上角静音；false=仅第 1 条点一次（若后续广告已记住静音状态可改为 false）
    MUTE_EACH_AD: true,
    // 今日 1 天 VIP 已领取时是否继续看“提前领第2天VIP”的广告（false = 领完今日就停）
    CLAIM_DAY2_VIP: false,
    // 单个广告最长等待秒数（兜底超时，实测汽水音乐广告一般为 20~40 秒）
    MAX_SINGLE_AD_SEC: 60,
    // 单个广告至少观看秒数（防止刚开始加载时误判关闭）
    MIN_SINGLE_AD_SEC: 10,
    // 整个脚本最长运行秒数（全局防卡死兜底）
    MAX_TOTAL_SEC: 360,
    // 运行日志路径（排障用）
    LOG_PATH: "/sdcard/脚本/qishui_last_run.log"
};

var PKG_LUNA = "com.luna.music";
var W = device.width;
var H = device.height;

// ==================== 日志与提示 ====================
function initLog() {
    try {
        files.ensureDir(CONFIG.LOG_PATH);
        files.write(
            CONFIG.LOG_PATH,
            "=== 汽水音乐自动看广告 " + new Date().toLocaleString() + " (" + W + "x" + H + ") ===\n"
        );
    } catch (e) {}
}

function logLine(msg) {
    var line = "[" + new Date().toLocaleTimeString() + "] " + msg;
    console.log(line);
    try {
        files.append(CONFIG.LOG_PATH, line + "\n");
    } catch (e) {}
}

function notify(msg) {
    logLine(msg);
    toast(msg);
}

// ==================== 紧急停止（音量下键） ====================
var stopped = false;
function setupEmergencyStop() {
    try {
        events.observeKey();
        events.onKeyDown("volume_down", function () {
            stopped = true;
            toast("已手动停止汽水音乐看广告脚本");
            exit();
        });
    } catch (e) {
        logLine("音量键监听初始化跳过: " + e);
    }
}

function checkStop(startMs) {
    if (stopped) {
        throw new Error("USER_STOPPED");
    }
    if (Date.now() - startMs > CONFIG.MAX_TOTAL_SEC * 1000) {
        throw new Error("GLOBAL_TIMEOUT");
    }
}

// ==================== 启动与切回汽水音乐 ====================
function launchLuna() {
    if (currentPackage() === PKG_LUNA) {
        return true;
    }
    logLine("正在打开汽水音乐...");
    try {
        app.launch(PKG_LUNA);
    } catch (e) {
        logLine("app.launch 异常: " + e);
    }
    for (var i = 0; i < 8; i++) {
        sleep(500);
        if (currentPackage() === PKG_LUNA) {
            return true;
        }
    }
    // 备用显式 Intent 启动
    try {
        app.startActivity({
            action: "android.intent.action.MAIN",
            category: "android.intent.category.LAUNCHER",
            packageName: PKG_LUNA,
            className: "com.luna.biz.main.main.MainActivity",
            flags: ["activity_new_task"]
        });
    } catch (e2) {
        logLine("startActivity 异常: " + e2);
    }
    for (var j = 0; j < 8; j++) {
        sleep(500);
        if (currentPackage() === PKG_LUNA) {
            return true;
        }
    }
    return currentPackage() === PKG_LUNA;
}

// ==================== 跳过开屏广告 ====================
function trySkipSplashAd() {
    var act = currentActivity() || "";
    if (act.indexOf("biz.ad.view.container.AdActivity") !== -1) {
        var skipBtn = id("com.luna.music:id/dsa").findOnce() || textStartsWith("跳过").findOnce();
        if (skipBtn) {
            var b = skipBtn.bounds();
            logLine("跳过开屏广告: " + (skipBtn.text() || "") + " " + b);
            click(b.centerX(), b.centerY());
            sleep(1500);
            return true;
        }
        sleep(1500);
        return true;
    }
    return false;
}

// ==================== 解析 VIP 底部弹窗 (AnimatedCommercialSheetDialog) ====================
function inspectCommercialSheet() {
    var all = selector().find();
    var descs = [];
    var hasDay1Vip = false;
    var hasClaimed = false;
    var claimedCount = 0;
    var hasEarlyDay2 = false;
    var maxStepNum = 0;
    var watchTextNode = null;
    var wideButtons = [];

    for (var i = 0; i < all.length; i++) {
        var n = all[i];
        var t = (n.text() || "").trim();
        var d = (n.desc() || "").trim();
        var clz = (n.className() || "").split(".").pop();
        var b = n.bounds();
        var txt = t || d;

        if (d) {
            descs.push(d);
            if (d.indexOf("第1天VIP") !== -1) hasDay1Vip = true;
            if (d === "已领取" || d.indexOf("已领取") !== -1) {
                hasClaimed = true;
                claimedCount++;
            }
            if (d.indexOf("提前领") !== -1 || d.indexOf("第2天VIP") !== -1) hasEarlyDay2 = true;
            var m = /^第(\d+)个$/.exec(d);
            if (m) {
                var num = parseInt(m[1], 10);
                if (num > maxStepNum) maxStepNum = num;
            }
        }

        if (txt && /^(去看视频|继续看视频|看视频得|看广告免费听)/.test(txt)) {
            if (b.top > H * 0.5 && b.bottom < H * 0.98) {
                watchTextNode = b;
            }
        }

        // Lynx 渲染的底部全宽按钮（“去看视频”在上，“1元开会员”/“无损音质”在下）
        if (
            clz === "ViewGroup" &&
            b.width() >= Math.round(W * 0.70) &&
            b.height() >= Math.round(H * 0.04) &&
            b.height() <= Math.round(H * 0.085) &&
            b.top >= Math.round(H * 0.65) &&
            b.bottom <= Math.round(H * 0.96)
        ) {
            wideButtons.push(b);
        }
    }

    wideButtons.sort(function (a, b) {
        return a.top - b.top;
    });

    var alreadyClaimedToday = (hasDay1Vip && hasClaimed) || (hasClaimed && hasEarlyDay2);
    var watchBtnBounds = watchTextNode || (wideButtons.length > 0 ? wideButtons[0] : null);

    return {
        descs: descs,
        alreadyClaimedToday: alreadyClaimedToday,
        claimedCount: claimedCount,
        maxStepNum: maxStepNum,
        watchBtnBounds: watchBtnBounds
    };
}

// ==================== 激励广告页控件分析 ====================
function inspectRewardAdTopBar() {
    var all = selector().find();
    var hasMusicIcon = false;
    var muteBtn = null;
    var closeBtn = null;
    var rightPill = null;
    var feedbackPill = null;
    var rewardText = null;
    var explicitCloseText = null;

    for (var i = 0; i < all.length; i++) {
        var n = all[i];
        var t = (n.text() || "").trim();
        var d = (n.desc() || "").trim();
        var clz = (n.className() || "").split(".").pop();
        var b = n.bounds();
        var txt = t || d;

        if (txt) {
            if (/领取成功|已获得奖励|奖励已领取|已领取奖励|恭喜获得/.test(txt)) {
                rewardText = txt;
            }
            if (
                b.top >= 0 &&
                b.bottom <= Math.round(H * 0.15) &&
                /^(跳过|关闭|关闭广告|跳过广告)$/.test(txt)
            ) {
                explicitCloseText = b;
            }
        }

        // 顶部状态条区域（约屏幕高度 4% ~ 13%）
        if (
            b.top >= Math.round(H * 0.035) &&
            b.bottom <= Math.round(H * 0.135) &&
            b.width() > 8 &&
            b.height() > 8
        ) {
            // 左上角「广告 | 🔊」静音喇叭图标（实测 Rect(219, 155 - 278, 259)）
            if (
                clz === "ImageView" &&
                b.left >= Math.round(W * 0.08) &&
                b.right <= Math.round(W * 0.35) &&
                b.width() <= Math.round(W * 0.12) &&
                b.height() <= Math.round(H * 0.06)
            ) {
                if (!muteBtn || b.left > muteBtn.left) {
                    muteBtn = b;
                }
            }
            // 右上角小图标 X（实测 Rect(1161, 192 - 1187, 218)）
            if (
                clz === "ImageView" &&
                b.left >= Math.round(W * 0.80) &&
                b.width() <= Math.round(W * 0.12) &&
                b.height() <= Math.round(H * 0.06)
            ) {
                if (!closeBtn || b.right > closeBtn.right) {
                    closeBtn = b;
                }
            }
            // 倒计时胶囊内的小图标（仅在倒计时期间存在，进入“领取成功”后消失）
            if (
                clz === "ImageView" &&
                b.left >= Math.round(W * 0.48) &&
                b.right <= Math.round(W * 0.72) &&
                b.width() <= Math.round(W * 0.08) &&
                b.height() <= Math.round(H * 0.04)
            ) {
                hasMusicIcon = true;
            }
            // 「反馈」胶囊（倒计时时 left≈0.42W；领取成功后右移到 left≈0.59W）
            if (
                clz === "ViewGroup" &&
                b.width() >= Math.round(W * 0.07) &&
                b.width() <= Math.round(W * 0.18) &&
                b.height() >= Math.round(H * 0.025) &&
                b.height() <= Math.round(H * 0.06) &&
                b.left >= Math.round(W * 0.35) &&
                b.right <= Math.round(W * 0.80)
            ) {
                feedbackPill = b;
            }
            // 右侧奖励状态胶囊（倒计时时 width≈0.39W；领取成功后缩窄到 width≈0.23W）
            if (
                clz === "ViewGroup" &&
                b.right >= Math.round(W * 0.90) &&
                b.left >= Math.round(W * 0.45) &&
                b.height() >= Math.round(H * 0.025) &&
                b.height() <= Math.round(H * 0.06)
            ) {
                rightPill = b;
            }
        }
    }

    var isRewardReady = false;
    var reason = "";
    if (rewardText) {
        isRewardReady = true;
        reason = "text:" + rewardText;
    } else if (feedbackPill && feedbackPill.left >= Math.round(W * 0.54) && !hasMusicIcon) {
        isRewardReady = true;
        reason = "feedbackShifted:" + feedbackPill.left;
    } else if (
        rightPill &&
        rightPill.left >= Math.round(W * 0.68) &&
        rightPill.width() <= Math.round(W * 0.28) &&
        !hasMusicIcon
    ) {
        isRewardReady = true;
        reason = "rightPillShrank:" + rightPill.left + "x" + rightPill.width();
    }

    return {
        isRewardReady: isRewardReady,
        reason: reason,
        muteBtn: muteBtn,
        closeBtn: explicitCloseText || closeBtn
    };
}

// ==================== 检测广告关闭后的续看/挽留居中弹窗 ====================
// 结构特征（实测两次一致）：
//   居中白色卡片 ViewGroup: b=(201, 782, 1079, 1796)
//   卡片正下方居中圆形关闭按钮 ImageView: b=(575, 1861, 705, 1991)
function detectRetentionModal() {
    // 优先检查是否有文字直接暴露
    var claimTxt = textMatches(/^(领取奖励|继续观看|再看一个|继续看视频)$/).findOnce();
    var exitTxt = textMatches(/^(坚持退出|残忍离开|放弃奖励|退出)$/).findOnce();
    if (claimTxt || exitTxt) {
        return {
            type: "text",
            claimBounds: claimTxt ? claimTxt.bounds() : null,
            exitBounds: exitTxt ? exitTxt.bounds() : null
        };
    }

    var all = selector().find();
    var card = null;
    var bottomClose = null;

    for (var i = 0; i < all.length; i++) {
        var n = all[i];
        var clz = (n.className() || "").split(".").pop();
        var b = n.bounds();
        var cxDiff = Math.abs(b.centerX() - W / 2);

        if (
            clz === "ViewGroup" &&
            cxDiff < W * 0.08 &&
            b.width() >= W * 0.55 &&
            b.width() <= W * 0.85 &&
            b.height() >= H * 0.25 &&
            b.height() <= H * 0.50 &&
            b.top >= H * 0.18 &&
            b.bottom <= H * 0.78
        ) {
            card = b;
        }
        if (
            clz === "ImageView" &&
            cxDiff < W * 0.08 &&
            b.width() >= W * 0.06 &&
            b.width() <= W * 0.16 &&
            Math.abs(b.width() - b.height()) <= W * 0.03 &&
            b.top >= H * 0.55 &&
            b.bottom <= H * 0.85
        ) {
            bottomClose = b;
        }
    }

    if (card && bottomClose && bottomClose.top >= card.bottom - 20 && bottomClose.top <= card.bottom + H * 0.10) {
        return {
            type: "lynx_card",
            card: card,
            bottomClose: bottomClose,
            // 绿色“领取奖励”按钮位于卡片纵深约 72.5% 处
            claimX: card.centerX(),
            claimY: Math.round(card.top + card.height() * 0.725),
            // 灰色“坚持退出”文字位于卡片纵深约 89% 处
            exitX: card.centerX(),
            exitY: Math.round(card.top + card.height() * 0.89)
        };
    }
    return null;
}

// ==================== 检测是否在广告 Activity ====================
function isAdActivity(act) {
    if (!act) return false;
    return (
        act.indexOf("ExcitingVideoActivity") !== -1 ||
        act.indexOf("RewardVideo") !== -1 ||
        act.indexOf("FullScreenVideo") !== -1
    );
}

// ==================== 主页备用入口：切到音乐 Tab 并点击「免费听」 ====================
function openFreeListenFromMain() {
    var direct = textMatches(/^(去看视频|看视频免费听|看广告免费听)$/).findOnce();
    if (direct) {
        var db = direct.bounds();
        if (db.top > 100 && db.bottom < H - 100) {
            logLine("首页直接发现入口: " + direct.text());
            click(db.centerX(), db.centerY());
            return true;
        }
    }

    // 切到中间「音乐」播放页
    var playTab = id("com.luna.music:id/navigation_tab_play").findOnce();
    if (playTab) {
        var pb = playTab.bounds();
        logLine("点击底部「音乐」Tab");
        click(pb.centerX(), pb.centerY());
        sleep(1200);
    }

    // 查找当前屏幕可见的「免费听」按钮
    var freeBtns = textContains("免费听").find();
    for (var i = 0; i < freeBtns.length; i++) {
        var b = freeBtns[i].bounds();
        if (b.top > Math.round(H * 0.10) && b.bottom < Math.round(H * 0.90) && b.width() > 30) {
            logLine("点击可见「免费听」入口: " + freeBtns[i].text() + " " + b);
            click(b.centerX(), b.centerY());
            return true;
        }
    }
    return false;
}

// ==================== 观看单条激励广告直至奖励领取并关闭 ====================
function watchSingleAd(adIndex, targetAds, globalStartMs) {
    notify("正在看第 " + adIndex + "/" + targetAds + " 个广告...");
    var adStartMs = Date.now();
    var readyStreak = 0;
    var closeAttempts = 0;
    var shouldMute = CONFIG.AUTO_MUTE_AD && (CONFIG.MUTE_EACH_AD || adIndex === 1);
    var mutedThisAd = !shouldMute;

    while (true) {
        checkStop(globalStartMs);
        var pkg = currentPackage();
        var act = currentActivity() || "";

        // 防止广告误跳转到了其他 App（如应用商店/浏览器/番茄小说）
        if (pkg !== PKG_LUNA) {
            logLine("检测到跳出汽水音乐 (" + pkg + ")，尝试返回...");
            back();
            sleep(1500);
            if (currentPackage() !== PKG_LUNA) {
                launchLuna();
                sleep(1500);
            }
            continue;
        }

        // 如果已经退出广告页，直接返回结果
        if (!isAdActivity(act)) {
            var leftElapsed = Math.floor((Date.now() - adStartMs) / 1000);
            logLine("已退出广告页，当前页: " + act + " (已停留 " + leftElapsed + "s)");
            return {
                earned: leftElapsed >= CONFIG.MIN_SINGLE_AD_SEC,
                exitedAdActivity: true,
                hasRetentionModal: false
            };
        }

        // 如果已经弹出续看/退出弹窗，交由外层决定“领取奖励”还是“坚持退出”
        var modal = detectRetentionModal();
        if (modal) {
            logLine("检测到广告关闭后弹窗 (" + modal.type + ")");
            return { earned: true, exitedAdActivity: false, hasRetentionModal: true, modal: modal };
        }

        var elapsedSec = Math.floor((Date.now() - adStartMs) / 1000);
        var topInfo = inspectRewardAdTopBar();

        // 开播后自动点击左上角「广告 | 🔊」静音按钮（不改系统音量）
        if (!mutedThisAd && !topInfo.isRewardReady && topInfo.muteBtn) {
            var mx = topInfo.muteBtn.centerX();
            var my = topInfo.muteBtn.centerY();
            logLine("点击第 " + adIndex + " 个广告左上角静音按钮: (" + mx + ", " + my + ") " + topInfo.muteBtn);
            click(mx, my);
            mutedThisAd = true;
            sleep(500);
        }

        if (topInfo.isRewardReady && elapsedSec >= CONFIG.MIN_SINGLE_AD_SEC) {
            readyStreak++;
            logLine("第 " + adIndex + " 个广告 T+" + elapsedSec + "s 检测到领取成功 (" + topInfo.reason + ") streak=" + readyStreak);
        } else {
            readyStreak = 0;
            if (elapsedSec % 10 === 0) {
                logLine("第 " + adIndex + " 个广告播放中 T+" + elapsedSec + "s...");
            }
        }

        var timeoutReached = elapsedSec >= CONFIG.MAX_SINGLE_AD_SEC;
        if (readyStreak >= 2 || timeoutReached) {
            if (timeoutReached) {
                logLine("达到单条广告最大等待时长(" + CONFIG.MAX_SINGLE_AD_SEC + "s)，尝试关闭");
            } else {
                notify("第 " + adIndex + "/" + targetAds + " 个广告已领取成功，准备关闭");
            }
            sleep(800);

            var cx = topInfo.closeBtn ? topInfo.closeBtn.centerX() : Math.round(W * 0.917);
            var cy = topInfo.closeBtn ? topInfo.closeBtn.centerY() : Math.round(H * 0.074);
            logLine("点击右上角关闭 X: (" + cx + ", " + cy + ")");
            click(cx, cy);
            closeAttempts++;
            sleep(2500);

            // 检查是否弹出了续看/挽留弹窗或已退出广告页
            if (!isAdActivity(currentActivity() || "")) {
                return { earned: true, exitedAdActivity: true, hasRetentionModal: false };
            }
            var afterModal = detectRetentionModal();
            if (afterModal) {
                return { earned: true, exitedAdActivity: false, hasRetentionModal: true, modal: afterModal };
            }
            if (closeAttempts >= 3) {
                logLine("多次点击 X 无响应，尝试系统返回键");
                back();
                sleep(2000);
                var mAfterBack = detectRetentionModal();
                return {
                    earned: true,
                    exitedAdActivity: !isAdActivity(currentActivity() || ""),
                    hasRetentionModal: !!mAfterBack,
                    modal: mAfterBack
                };
            }
            readyStreak = 0;
            continue;
        }

        sleep(2000);
    }
}

// ==================== 防止重复多开（清理旧实例） ====================
function stopDuplicateInstances() {
    try {
        var myEngine = engines.myEngine();
        var mySource = String(myEngine.getSource());
        var list = engines.all();
        for (var i = 0; i < list.length; i++) {
            var e = list[i];
            if (e !== myEngine && String(e.getSource()) === mySource) {
                logLine("检测到旧的同名脚本实例，自动终止旧实例");
                e.forceStop();
            }
        }
    } catch (err) {
        logLine("去重检查跳过: " + err);
    }
}

// ==================== 主流程 ====================
function main() {
    initLog();
    stopDuplicateInstances();

    if (!auto.service) {
        notify("AutoJs6 无障碍服务未开启！请先重新打开 AutoJs6 无障碍开关");
        auto.waitFor();
    }
    setupEmergencyStop();

    try {
        device.keepScreenDim(CONFIG.MAX_TOTAL_SEC * 1000);
    } catch (e) {
        logLine("keepScreenDim 跳过: " + e);
    }

    var globalStartMs = Date.now();
    var targetAds = CONFIG.DEFAULT_TARGET_ADS;
    var completedAds = 0;
    var mainRetries = 0;

    try {
        notify("开始执行：汽水音乐自动看广告领 VIP");
        if (!launchLuna()) {
            notify("未能自动切到汽水音乐，请检查 AutoJs6「后台弹出界面」权限（或手动切过去）");
            // 最多再等 10 秒，允许用户手动切到汽水音乐
            for (var w = 0; w < 10; w++) {
                sleep(1000);
                if (currentPackage() === PKG_LUNA) break;
            }
            if (currentPackage() !== PKG_LUNA) {
                notify("未进入汽水音乐，脚本结束");
                return;
            }
        }

        sleep(2500);

        while (completedAds < targetAds) {
            checkStop(globalStartMs);

            if (currentPackage() !== PKG_LUNA) {
                launchLuna();
                sleep(1500);
                continue;
            }

            if (trySkipSplashAd()) {
                continue;
            }

            var act = currentActivity() || "";

            // 1. 底部 VIP 看视频弹窗
            if (act.indexOf("AnimatedCommercialSheetDialog") !== -1) {
                var sheet = inspectCommercialSheet();
                logLine("识别到底部 VIP 弹窗: descs=" + JSON.stringify(sheet.descs) + " maxStep=" + sheet.maxStepNum + " claimed=" + sheet.alreadyClaimedToday);

                if (sheet.alreadyClaimedToday && !CONFIG.CLAIM_DAY2_VIP) {
                    notify("今日 1 天 VIP 已领取完毕！");
                    back();
                    sleep(800);
                    break;
                }

                if (sheet.maxStepNum >= 1 && sheet.maxStepNum <= 5) {
                    var remaining = Math.max(1, sheet.maxStepNum - sheet.claimedCount);
                    if (completedAds === 0) {
                        targetAds = remaining;
                        logLine("按弹窗动态更新本次需观看广告数为: " + targetAds + " (总步骤=" + sheet.maxStepNum + ", 已领=" + sheet.claimedCount + ")");
                    }
                }

                if (sheet.watchBtnBounds) {
                    logLine("点击「去看视频」: " + sheet.watchBtnBounds);
                    click(sheet.watchBtnBounds.centerX(), sheet.watchBtnBounds.centerY());
                } else {
                    logLine("使用兜底坐标点击「去看视频」");
                    click(Math.round(W * 0.5), Math.round(H * 0.823));
                }
                sleep(3000);
                continue;
            }

            // 2. 已在激励视频广告页
            if (isAdActivity(act)) {
                // 先检查是否停留在上一个广告的续看弹窗上
                var pendingModal = detectRetentionModal();
                if (!pendingModal) {
                    var res = watchSingleAd(completedAds + 1, targetAds, globalStartMs);
                    if (res.earned) {
                        completedAds++;
                        logLine("已完成广告计数: " + completedAds + "/" + targetAds);
                    } else {
                        logLine("广告页提前退出（未达最短时长），不计入已完成次数");
                    }

                    if (res.hasRetentionModal && res.modal) {
                        pendingModal = res.modal;
                    }
                }

                if (pendingModal) {
                    if (completedAds < targetAds) {
                        logLine("还需继续看下一条广告 (" + completedAds + "/" + targetAds + ")，点击「领取奖励」");
                        if (pendingModal.type === "text" && pendingModal.claimBounds) {
                            click(pendingModal.claimBounds.centerX(), pendingModal.claimBounds.centerY());
                        } else {
                            click(pendingModal.claimX, pendingModal.claimY);
                        }
                        sleep(3000);
                    } else {
                        logLine("已看满目标次数 (" + completedAds + "/" + targetAds + ")，点击「坚持退出」");
                        if (pendingModal.type === "text" && pendingModal.exitBounds) {
                            click(pendingModal.exitBounds.centerX(), pendingModal.exitBounds.centerY());
                        } else {
                            click(pendingModal.exitX, pendingModal.exitY);
                        }
                        sleep(2500);
                    }
                }
                continue;
            }

            // 3. 在主界面（弹窗未自动弹出时走备用入口「免费听」）
            if (act.indexOf("MainActivity") !== -1) {
                mainRetries++;
                if (mainRetries > 6) {
                    notify("未找到「免费听」或视频广告入口，请检查页面后重试");
                    break;
                }
                if (openFreeListenFromMain()) {
                    sleep(2500);
                } else {
                    sleep(2000);
                }
                continue;
            }

            // 其他中间页面稍等
            logLine("等待页面稳定，当前 Activity: " + act);
            sleep(1500);
        }

        // 收尾：如果退出广告后还留着「再看2个得第2天VIP」弹窗，顺手关掉回到听歌页
        sleep(1000);
        if ((currentActivity() || "").indexOf("AnimatedCommercialSheetDialog") !== -1) {
            var finalSheet = inspectCommercialSheet();
            if (finalSheet.alreadyClaimedToday) {
                logLine("最终确认：今日 1 天 VIP 已领取");
            }
            back();
            sleep(600);
        }

        try {
            device.vibrate(200);
        } catch (e) {}
        notify("汽水音乐看广告任务完成！本次共观看 " + completedAds + " 个视频，可以免费听歌啦");
    } catch (err) {
        if (String(err).indexOf("USER_STOPPED") === -1) {
            logLine("脚本异常结束: " + err);
            notify("脚本中断: " + err);
        }
    } finally {
        try {
            device.cancelKeepingAwake();
        } catch (e) {}
    }
}

main();
