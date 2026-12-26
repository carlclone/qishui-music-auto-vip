/**
 * 通用无障碍 UI 控件树抓取工具（用于汽水音乐升级改版后重新采集界面结构）
 *
 * 使用方式（通过 ADB 远程触发）：
 *   adb push tools/dump_ui.js /sdcard/Download/dump_ui.js
 *   adb shell am start -a android.intent.action.VIEW \
 *       -d "file:///sdcard/Download/dump_ui.js" \
 *       -t "application/x-javascript" \
 *       -n org.autojs.autojs6/org.autojs.autojs.external.open.RunIntentActivity
 *   adb pull /sdcard/Download/ui_dump.txt .
 */

auto.waitFor();
sleep(1000);

var lines = [];
lines.push("=== UI DUMP | " + new Date().toLocaleString() + " ===");
lines.push("device=" + device.width + "x" + device.height);
lines.push("pkg=" + currentPackage() + " | act=" + currentActivity());

var all = selector().find();
lines.push("total_nodes=" + all.length);

for (var i = 0; i < all.length; i++) {
    var n = all[i];
    var t = (n.text() || "").replace(/\n/g, " ");
    var d = (n.desc() || "").replace(/\n/g, " ");
    var id = n.id() || "";
    var clz = (n.className() || "").split(".").pop();
    var b = n.bounds();
    lines.push(
        i + ": [" + clz + "] id=" + id +
        " t=" + JSON.stringify(t) +
        " d=" + JSON.stringify(d) +
        " clk=" + n.clickable() +
        " b=(" + b.left + "," + b.top + "," + b.right + "," + b.bottom + ")"
    );
}

var outPath = "/sdcard/Download/ui_dump.txt";
files.write(outPath, lines.join("\n") + "\n");
toast("控件树已导出至 " + outPath + " (" + all.length + " 节点)");
