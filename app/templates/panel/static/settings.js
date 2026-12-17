/* NAS控制面板 · 设置页脚本（启动 / 电源 / CPU）
   三个页面共用：由 <body data-panel="boot|power|cpu"> 决定渲染哪一页。 */
(function () {
  "use strict";

  /* ---------- 基础工具 ---------- */
  // 页面可能被挂在 /cgi/ThirdParty/<app>/index.cgi/panel/xxx 下，接口要回到应用根。
  function appRoot() {
    var p = location.pathname;
    var m = p.match(/^(\/app\/[^\/?#]+)/);
    if (m) return m[1] + "/";
    var i = p.indexOf("/panel/");
    if (i >= 0) return p.slice(0, i + 1);
    return "/";
  }
  var ROOT = appRoot();

  function api(path, opts) {
    return fetch(ROOT + path.replace(/^\//, ""), Object.assign({ credentials: "same-origin" }, opts || {}))
      .then(function (r) {
        return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; });
      })
      .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
  }

  function post(path, body) {
    return api(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
  }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var toastTimer = null;
  function toast(msg, kind) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.className = "toast show " + (kind || "ok");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = "toast " + (kind || "ok"); }, 3200);
  }

  function fmtFreq(v) {
    var n = Number(v);
    if (!v || isNaN(n) || n <= 0) return "—";
    return (n / 1000000).toFixed(2) + " GHz";
  }

  // 与主界面同步明暗主题
  function syncTheme() {
    var t = null;
    try { t = parent.document.documentElement.getAttribute("data-theme"); } catch (e) { t = null; }
    if (!t) {
      try { t = localStorage.getItem("nasdash-theme"); } catch (e) { t = null; }
    }
    if (t) document.documentElement.setAttribute("data-theme", t);
  }
  syncTheme();
  setInterval(syncTheme, 1200);

  // 把自身内容高度告诉父页面，让主界面里的 iframe 自动长高（避免框内再套滚动条）
  var PANEL = "";
  var lastH = 0;
  function postHeight() {
    if (!PANEL) {
      PANEL = (document.body && document.body.getAttribute("data-panel")) || "";
      if (!PANEL) return;
    }
    var h = Math.max(document.documentElement.scrollHeight || 0, document.body ? document.body.scrollHeight : 0);
    if (!h || Math.abs(h - lastH) < 2) return;
    lastH = h;
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ __panelH: h, __panel: PANEL }, "*");
      }
    } catch (e) {}
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", postHeight);
  } else {
    postHeight();
  }
  window.addEventListener("load", postHeight);
  window.addEventListener("resize", postHeight);
  if (window.ResizeObserver) {
    try {
      var ro = new ResizeObserver(postHeight);
      if (document.body) ro.observe(document.body);
      else document.addEventListener("DOMContentLoaded", function () { ro.observe(document.body); });
    } catch (e) {}
  }
  setInterval(postHeight, 1500);

  /* ---------- 表单片段 ---------- */
  function fieldHtml(f, value) {
    var label = '<span>' + (f.label || f.key) + (f.hint ? '　<b style="font-weight:400;color:var(--c-text-3)">' + esc(f.hint) + "</b>" : "") + "</span>";
    var input;
    if (f.options) {
      input = '<select data-key="' + esc(f.key) + '">' + f.options.map(function (o) {
        var ov = typeof o === "string" ? o : o.value;
        var ol = typeof o === "string" ? (o === "" ? "默认（不设置）" : o) : o.label;
        return '<option value="' + esc(ov) + '"' + (String(value || "") === String(ov) ? " selected" : "") + ">" + esc(ol) + "</option>";
      }).join("") + "</select>";
    } else {
      input = '<input type="text" spellcheck="false" data-key="' + esc(f.key) + '" value="' + esc(value || "") + '">';
    }
    return '<label class="field' + (f.wide ? " wide" : "") + '">' + label + input + "</label>";
  }

  function collect(container) {
    var out = {};
    Array.prototype.forEach.call(container.querySelectorAll("[data-key]"), function (el) {
      out[el.getAttribute("data-key")] = el.value;
    });
    return out;
  }

  function headEls() {
    return {
      sub: document.getElementById("pSub"),
      acts: document.getElementById("pActs"),
      body: document.getElementById("pBody"),
    };
  }

  function setActions(html) {
    var h = headEls();
    if (h.acts) h.acts.innerHTML = html;
  }

  function busy(on) {
    var b = document.getElementById("btnSave");
    if (b) { b.disabled = !!on; b.classList.toggle("saving", !!on); }
  }

  function icon(name) {
    var paths = {
      save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7H7v7"/><path d="M7 3v4h8"/>',
      refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    };
    return '<svg viewBox="0 0 24 24">' + (paths[name] || "") + "</svg>";
  }

  /* =====================================================================
     启动设置（GRUB）
     ===================================================================== */
  var BOOT_FIELDS = [
    { key: "GRUB_TIMEOUT", label: "启动菜单等待时间", hint: "秒，0 表示直接启动" },
    { key: "GRUB_TIMEOUT_STYLE", label: "等待样式", options: ["", "menu", "countdown", "hidden"] },
    { key: "GRUB_DEFAULT", label: "默认启动项", hint: "0 为首项；saved 为上次选择" },
    { key: "GRUB_DISABLE_OS_PROBER", label: "关闭其他系统探测", options: ["", "true", "false"] },
    { key: "GRUB_CMDLINE_LINUX_DEFAULT", label: "内核参数（GRUB_CMDLINE_LINUX_DEFAULT）", wide: true, hint: "开机菜单默认使用的参数" },
    { key: "GRUB_CMDLINE_LINUX", label: "常驻内核参数（GRUB_CMDLINE_LINUX）", wide: true, hint: "恢复模式也生效" },
  ];

  var KERNEL_PARAMS = [
    ["quiet", "精简内核启动日志输出"],
    ["splash", "开机显示图形启动画面"],
    ["nomodeset", "不加载内核显卡模式设置，黑屏/花屏时常用"],
    ["console=ttyS0,115200n8", "把控制台输出到串口（调试用）"],
    ["net.ifnames=0", "网卡命名回到 eth0 传统方式"],
    ["panic=5", "内核 panic 后 5 秒自动重启"],
    ["nowatchdog", "关闭硬件看门狗，避免无故重启"],
    ["pcie_aspm=off", "关闭 PCIe 省电，解决部分设备掉线"],
    ["modprobe.blacklist=模块名", "启动时不加载指定驱动模块"],
    ["iommu=pt", "IOMMU 直通模式，虚拟机直通更稳"],
    ["intel_iommu=on", "开启 Intel IOMMU（虚拟化直通）"],
    ["amd_iommu=on", "开启 AMD IOMMU（虚拟化直通）"],
    ["intremap=off", "关闭中断重映射，部分老平台兼容"],
    ["amd_iommu_intr=legacy", "AMD 平台中断兼容模式"],
    ["nox2apic", "禁用 x2APIC，兼容老主板"],
    ["intel_pstate=disable", "禁用 intel_pstate，改用 acpi-cpufreq"],
    ["amd_pstate=disable", "禁用 amd_pstate 驱动"],
    ["split_lock_detect=off", "关闭分锁检测，提升部分应用性能"],
    ["hugepages=数量", "预留大页内存数量"],
    ["transparent_hugepage=never", "关闭透明大页，数据库类应用更稳"],
    ["mitigations=off", "关闭 CPU 漏洞缓解（性能提升，安全性下降）"],
    ["nosmp", "只使用单核启动（排障用）"],
    ["maxcpus=数量", "限制启动时启用的 CPU 核心数"],
    ["nohz_full=核心范围", "指定核心进入无时钟中断模式（低延迟）"],
    ["irqaffinity=核心范围", "把中断绑定到指定核心"],
    ["processor.max_cstate=1", "限制 CPU 最深睡眠等级，减少唤醒延迟"],
    ["idle=poll", "CPU 空闲时忙等，响应最快但最费电"],
    ["nmi_watchdog=0", "关闭 NMI 看门狗"],
    ["audit=0", "关闭内核审计，减少开销"],
    ["sysrq_always_enabled", "始终开启 SysRq 组合键"],
  ];

  var Boot = {
    load: function () {
      return api("api/settings/boot").then(function (r) {
        if (!r.ok) { toast("读取启动设置失败：" + (r.error || "未知错误"), "err"); return; }
        Boot.render(r.boot);
      });
    },
    render: function (boot) {
      var h = headEls();
      var parsed = (boot && boot.parsed) || {};
      h.sub.textContent = "编辑 " + ((boot && boot.path) || "/etc/default/grub") + "，保存后可自动重新生成 grub 引导配置";
      setActions(
        '<label class="switch"><input type="checkbox" id="chkApply" checked>更新引导配置</label>' +
        '<button class="btn" id="btnReload">' + icon("refresh") + "刷新</button>" +
        '<button class="btn primary" id="btnSave">' + icon("save") + "保存</button>"
      );
      document.getElementById("btnReload").onclick = function () { busy(false); Boot.load(); };
      document.getElementById("btnSave").onclick = function () { Boot.save(); };

      var fields = BOOT_FIELDS.map(function (f) { return fieldHtml(f, parsed[f.key]); }).join("");
      var rows = KERNEL_PARAMS.map(function (p) {
        return '<tr><td class="mono">' + esc(p[0]) + '</td><td class="wrap">' + esc(p[1]) + "</td></tr>";
      }).join("");

      h.body.innerHTML =
        '<div class="note">修改内核参数属于底层调整。保存后会自动执行 <code>update-grub</code>（失败再试 grub-mkconfig），' +
        "新参数在<b>下次重启</b>后生效。写错参数可能导致无法开机，请确认无误再保存。</div>" +
        '<div class="card"><h3>引导参数<span class="grow"></span><span class="tag">/etc/default/grub</span></h3>' +
        '<div class="grid">' + fields + "</div></div>" +
        '<div class="card"><h3>常用内核参数速查</h3><div class="twrap"><table><thead><tr><th style="width:270px">参数</th><th>说明</th></tr></thead><tbody>' +
        rows + "</tbody></table></div></div>";
    },
    save: function () {
      var body = document.getElementById("pBody");
      var changes = collect(body);
      var apply = document.getElementById("chkApply").checked;
      busy(true);
      post("api/settings/boot", { changes: changes, apply: apply }).then(function (r) {
        busy(false);
        if (r.ok) { toast("启动设置已保存" + (apply ? "，引导配置已更新" : ""), "ok"); }
        else { toast("保存失败：" + (r.error || "未知错误"), "err"); }
      });
    },
  };

  /* =====================================================================
     电源设置（systemd-logind）
     ===================================================================== */
  var POWER_OPTIONS = [
    { value: "", label: "默认（不设置）" },
    { value: "poweroff", label: "关机" },
    { value: "reboot", label: "重启" },
    { value: "suspend", label: "休眠（挂起到内存）" },
    { value: "hibernate", label: "冬眠（挂起到硬盘）" },
    { value: "ignore", label: "忽略（不做任何处理）" },
    { value: "lock", label: "锁定屏幕" },
    { value: "kexec", label: "重启（kexec，跳过 BIOS）" },
    { value: "suspend-then-hibernate", label: "先休眠再冬眠" },
  ];

  var POWER_FIELDS = [
    { key: "HandlePowerKey", label: "短按电源键" },
    { key: "HandlePowerKeyLongPress", label: "长按电源键" },
    { key: "HandleRebootKey", label: "短按重启键" },
    { key: "HandleRebootKeyLongPress", label: "长按重启键" },
    { key: "HandleSuspendKey", label: "短按休眠键" },
    { key: "HandleSuspendKeyLongPress", label: "长按休眠键" },
    { key: "HandleHibernateKey", label: "短按冬眠键" },
    { key: "HandleHibernateKeyLongPress", label: "长按冬眠键" },
    { key: "HandleLidSwitch", label: "合上机盖" },
    { key: "HandleLidSwitchExternalPower", label: "合上机盖（接外接电源）" },
    { key: "HandleLidSwitchDocked", label: "合上机盖（已接扩展坞）" },
  ];

  var Power = {
    load: function () {
      return api("api/settings/power").then(function (r) {
        if (!r.ok) { toast("读取电源设置失败：" + (r.error || "未知错误"), "err"); return; }
        Power.render(r.power);
      });
    },
    render: function (power) {
      var h = headEls();
      var parsed = (power && power.parsed) || {};
      var svc = (power && power.service) || "unknown";
      var svcCls = svc === "active" ? "ok" : (svc === "unknown" ? "" : "warn");
      h.sub.textContent = "设置电源键 / 休眠键 / 机盖动作，对应 systemd-logind 的 /etc/systemd/logind.conf";
      setActions(
        '<label class="switch"><input type="checkbox" id="chkApply" checked>重启 logind 服务</label>' +
        '<button class="btn" id="btnReload">' + icon("refresh") + "刷新</button>" +
        '<button class="btn primary" id="btnSave">' + icon("save") + "保存</button>"
      );
      document.getElementById("btnReload").onclick = function () { Power.load(); };
      document.getElementById("btnSave").onclick = function () { Power.save(); };

      var fields = POWER_FIELDS.map(function (f) {
        var v = parsed[f.key];
        var val = v === undefined ? "" : v;
        var opt = POWER_OPTIONS.slice();
        if (val && !opt.some(function (o) { return o.value === val; })) opt.push({ value: val, label: val });
        return fieldHtml({ key: f.key, label: f.label, options: opt }, val);
      }).join("");

      h.body.innerHTML =
        '<div class="note quiet">这些设置决定「按下电源键 / 休眠键」「合上机盖」时系统做什么。' +
        "台式 NAS 常用「按下电源键 → 关机」「长按电源键 → 忽略（避免误触硬断电）」。<br>" +
        '当前 logind 服务状态：<span class="badge ' + svcCls + '">' + esc(svc) + "</span></div>" +
        '<div class="card"><h3>按键与机盖动作<span class="grow"></span><span class="tag">/etc/systemd/logind.conf → [Login]</span></h3>' +
        '<div class="grid">' + fields + "</div>" +
        '<div class="hint">留空表示不写入该项，沿用系统默认行为。保存勾选「重启 logind 服务」后立即生效，无需重启整机。</div></div>';
    },
    save: function () {
      var changes = collect(document.getElementById("pBody"));
      var apply = document.getElementById("chkApply").checked;
      busy(true);
      post("api/settings/power", { changes: changes, apply: apply }).then(function (r) {
        busy(false);
        if (r.ok) { toast("电源设置已保存" + (apply ? "，logind 已重启" : ""), "ok"); Power.render(r.power); }
        else { toast("保存失败：" + (r.error || "未知错误"), "err"); }
      });
    },
  };

  /* =====================================================================
     CPU 设置（cpufreq）
     ===================================================================== */
  function cpuRowsHtml(items) {
    if (!items || !items.length) {
      return '<tr><td colspan="8" class="empty">未读取到 cpufreq 信息（部分平台/虚拟机不提供调频接口）</td></tr>';
    }
    return items.map(function (it) {
      var boost = it.boost === undefined ? "—" : (it.boost === "1" ? '<span class="badge ok">开</span>' : '<span class="badge">关</span>');
      return "<tr>" +
        '<td class="mono">' + esc(it.name) + "</td>" +
        '<td class="mono">' + esc(it.scaling_driver || "—") + "</td>" +
        '<td class="mono">' + fmtFreq(it.cur_freq) + "</td>" +
        '<td class="mono">' + fmtFreq(it.min_freq) + "</td>" +
        '<td class="mono">' + fmtFreq(it.max_freq) + "</td>" +
        "<td>" + esc(it.governor || "—") + "</td>" +
        "<td>" + esc(it.epp || "—") + "</td>" +
        "<td>" + boost + "</td></tr>";
    }).join("");
  }

  function cpuItems(cpu) {
    var policies = (cpu && cpu.policies) || [];
    var cpus = (cpu && cpu.cpus) || [];
    return policies.length ? policies : cpus;
  }

  var Gov = {
    timer: null,
    auto: true,
    load: function (silent) {
      var t0 = Date.now();
      return api("api/settings/cpu").then(function (r) {
        if (!r.ok) {
          if (!silent) toast("读取 CPU 设置失败：" + (r.error || "未知错误"), "err");
          return;
        }
        var ms = Date.now() - t0;
        if (silent && document.getElementById("cpuRows")) Gov.patch(r.cpu, ms);
        else Gov.render(r.cpu, ms);
      });
    },
    setUpdated: function (ms) {
      var el = document.getElementById("updAt");
      if (!el) return;
      var d = new Date();
      var p = function (n) { return (n < 10 ? "0" : "") + n; };
      el.textContent = "更新于 " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()) +
        (ms === undefined ? "" : "（" + (ms / 1000).toFixed(2) + "s）");
    },
    render: function (cpu, ms) {
      var h = headEls();
      var items = cpuItems(cpu);
      var extra = (cpu && cpu.extra) || {};
      var cur = items[0] || {};

      var govs = [];
      items.forEach(function (i) {
        (i.available_governors || []).forEach(function (g) { if (govs.indexOf(g) < 0) govs.push(g); });
      });
      var epps = [];
      items.forEach(function (i) {
        (i.available_epp || []).forEach(function (p) { if (epps.indexOf(p) < 0) epps.push(p); });
      });

      h.sub.textContent = "调整 CPU 调频策略（governor）、频率上下限与能效偏好，保存后一并设为开机自动应用";
      setActions(
        '<span class="upd" id="updAt"></span>' +
        '<label class="switch"><input type="checkbox" id="chkAuto"' + (Gov.auto ? " checked" : "") + '>自动刷新</label>' +
        '<button class="btn" id="btnReload">' + icon("refresh") + "刷新</button>" +
        '<button class="btn primary" id="btnSave">' + icon("save") + "保存</button>"
      );
      document.getElementById("btnReload").onclick = function () { Gov.load(false); };
      document.getElementById("btnSave").onclick = function () { Gov.save(); };
      var chk = document.getElementById("chkAuto");
      chk.onchange = function () {
        Gov.auto = chk.checked;
        try { localStorage.setItem("nasdash_cpu_autorefresh", Gov.auto ? "1" : "0"); } catch (e) {}
        if (Gov.auto) { Gov.startAuto(); toast("已开启自动刷新（每 5 秒）", "ok"); }
        else { Gov.stopAuto(); toast("已关闭自动刷新", "ok"); }
      };

      var freqHtml =
        '<label class="field"><span>最小频率（kHz）<b style="font-weight:400;color:var(--c-text-3)" id="hintMin">' + fmtFreq(cur.min_freq) + "</b></span>" +
        '<input type="number" step="100000" min="0" data-key="min_freq" value="' + esc(cur.min_freq || "") + '"></label>' +
        '<label class="field"><span>最大频率（kHz）<b style="font-weight:400;color:var(--c-text-3)" id="hintMax">' + fmtFreq(cur.max_freq) + "</b></span>" +
        '<input type="number" step="100000" min="0" data-key="max_freq" value="' + esc(cur.max_freq || "") + '"></label>';

      var govHtml = govs.length
        ? fieldHtml({ key: "governor", label: "调频策略", options: govs }, cur.governor)
        : fieldHtml({ key: "governor", label: "调频策略", hint: "当前内核未提供可选策略" }, cur.governor || "");
      var eppHtml = epps.length
        ? fieldHtml({ key: "epp", label: "能效偏好 EPP", options: epps }, cur.epp)
        : "";

      var extraHtml = "";
      if (extra.boost !== undefined) extraHtml += fieldHtml({ key: "boost", label: "睿频 Boost", options: [{ value: "1", label: "开启" }, { value: "0", label: "关闭" }] }, String(extra.boost));
      if (extra.no_turbo !== undefined) extraHtml += fieldHtml({ key: "no_turbo", label: "Intel 睿频", options: [{ value: "0", label: "允许（no_turbo=0）" }, { value: "1", label: "禁用（no_turbo=1）" }] }, String(extra.no_turbo));
      if (extra.amd_pstate_prefcore !== undefined) extraHtml += fieldHtml({ key: "amd_pstate_prefcore", label: "AMD 优先核心", options: [{ value: "enabled", label: "启用" }, { value: "disabled", label: "关闭" }] }, String(extra.amd_pstate_prefcore));

      var tip = "";
      if (extra.intel_pstate_status) tip += "intel_pstate：" + esc(extra.intel_pstate_status) + "　";
      if (extra.amd_pstate_status) tip += "amd_pstate：" + esc(extra.amd_pstate_status) + "　";

      h.body.innerHTML =
        '<div class="note quiet">' + (tip ? "驱动状态 — " + tip + "<br>" : "") +
        "「性能 performance」响应最快、「节能 powersave」最省电、「schedutil / ondemand」按负载动态调整。" +
        "保存后会写入一条开机自启的 systemd 服务，重启后依然生效。</div>" +
        '<div class="card"><h3>调频设置<span class="grow"></span><span class="tag">/sys/devices/system/cpu/cpufreq</span></h3>' +
        '<div class="grid">' + freqHtml + govHtml + eppHtml + "</div>" +
        (extraHtml ? '<div class="grid" style="margin-top:12px">' + extraHtml + "</div>" : "") +
        '<div class="hint">频率单位为 kHz，例如 800000 = 0.80 GHz、3600000 = 3.60 GHz。留空表示不修改。</div></div>' +
        '<div class="card"><h3>CPU 列表<span class="grow"></span><span class="tag" id="cpuCount">' + items.length + " 组</span></h3>" +
        '<div class="twrap"><table><thead><tr><th>名称</th><th>驱动</th><th>当前频率</th><th>最小频率</th><th>最大频率</th><th>策略</th><th>EPP</th><th>Boost</th></tr></thead><tbody id="cpuRows">' +
        cpuRowsHtml(items) + "</tbody></table></div></div>";

      Gov.setUpdated(ms);
      Gov.startAuto();
    },
    patch: function (cpu, ms) {
      var items = cpuItems(cpu);
      var rows = document.getElementById("cpuRows");
      if (rows) rows.innerHTML = cpuRowsHtml(items);
      var cnt = document.getElementById("cpuCount");
      if (cnt) cnt.textContent = items.length + " 组";
      var cur = items[0] || {};
      var a = document.getElementById("hintMin");
      if (a) a.textContent = fmtFreq(cur.min_freq);
      var b = document.getElementById("hintMax");
      if (b) b.textContent = fmtFreq(cur.max_freq);
      Gov.setUpdated(ms);
    },
    startAuto: function () {
      Gov.stopAuto();
      if (!Gov.auto) return;
      Gov.timer = setInterval(function () {
        if (document.hidden) return;
        if (!document.getElementById("cpuRows")) return;
        var b = document.getElementById("btnSave");
        if (b && b.disabled) return;
        Gov.load(true);
      }, 5000);
    },
    stopAuto: function () {
      if (Gov.timer) { clearInterval(Gov.timer); Gov.timer = null; }
    },
    save: function () {
      var settings = collect(document.getElementById("pBody"));
      busy(true);
      post("api/settings/cpu", { settings: settings }).then(function (r) {
        busy(false);
        if (r.ok) {
          toast("CPU 设置已应用，并已加入开机自启", "ok");
          if (r.cpu) Gov.render(r.cpu);
        } else {
          toast("保存失败：" + (r.error || "未知错误"), "err");
        }
      });
    },
  };

  /* =====================================================================
     SSH 设置（sshd_config.d）
     ===================================================================== */
  var SSH_FIELDS = [
    { key: "PermitRootLogin", label: "允许 root 登录" },
    { key: "PasswordAuthentication", label: "允许密码登录" },
    { key: "PubkeyAuthentication", label: "允许密钥登录" },
    { key: "PermitEmptyPasswords", label: "允许空密码" },
    { key: "PermitTTY", label: "允许 TTY 分配" },
    { key: "X11Forwarding", label: "允许 X11 转发" },
    { key: "AllowTcpForwarding", label: "允许 TCP 转发" },
    { key: "AllowAgentForwarding", label: "允许 Agent 转发" },
    { key: "GatewayPorts", label: "允许远程网关端口" },
  ];

  var YN = function (extra) {
    var o = [{ value: "yes", label: "是" }, { value: "no", label: "否" }];
    return extra ? o.concat(extra) : o;
  };
  var SSH_OPTIONS = {
    PermitRootLogin: YN([{ value: "prohibit-password", label: "prohibit-password" }]),
    PasswordAuthentication: YN(),
    PubkeyAuthentication: YN(),
    PermitEmptyPasswords: YN(),
    PermitTTY: YN(),
    X11Forwarding: YN(),
    AllowTcpForwarding: YN(),
    AllowAgentForwarding: YN(),
    GatewayPorts: YN([{ value: "clientspecified", label: "clientspecified" }]),
  };

  var SSH_HINTS = {
    PermitRootLogin: "prohibit-password＝只允许密钥登录 root",
    PasswordAuthentication: "关掉后只能用密钥登录",
    GatewayPorts: "clientspecified＝允许客户端自行指定绑定地址",
  };

  var Ssh = {
    load: function () {
      return api("api/settings/ssh").then(function (r) {
        if (!r.ok) { toast("读取 SSH 设置失败：" + (r.error || "未知错误"), "err"); return; }
        Ssh.render(r.ssh);
      });
    },
    render: function (ssh) {
      var h = headEls();
      var parsed = (ssh && ssh.parsed) || {};
      var svc = (ssh && ssh.service) || "unknown";
      var svcCls = svc === "active" ? "ok" : (svc === "unknown" ? "" : "warn");
      h.sub.textContent = "配置 sshd 登录与转发策略，写入 " + ((ssh && ssh.path) || "/etc/ssh/sshd_config.d/trim_sshd.conf");
      setActions(
        '<label class="switch"><input type="checkbox" id="chkApply" checked>重启 SSH 服务</label>' +
        '<button class="btn" id="btnReload">' + icon("refresh") + "刷新</button>" +
        '<button class="btn primary" id="btnSave">' + icon("save") + "保存</button>"
      );
      document.getElementById("btnReload").onclick = function () { Ssh.load(); };
      document.getElementById("btnSave").onclick = function () { Ssh.save(); };

      var fields = SSH_FIELDS.map(function (f) {
        var val = parsed[f.key] === undefined ? "" : String(parsed[f.key]);
        var opt = SSH_OPTIONS[f.key].slice();
        var known = opt.map(function (o) { return typeof o === "string" ? o : o.value; });
        if (val && known.indexOf(val) < 0) opt.push(val);
        return fieldHtml({ key: f.key, label: f.label, hint: SSH_HINTS[f.key] || "", options: opt }, val);
      }).join("");

      h.body.innerHTML =
        '<div class="note quiet">这些设置写进独立文件，不改动主配置 <code>/etc/ssh/sshd_config</code>，系统升级重置主配置也不影响。<br>' +
        '当前 SSH 服务状态：<span class="badge ' + svcCls + '">' + esc(svc) + "</span></div>" +
        '<div class="note warn">关掉「允许密码登录」前，<b>先确认你已经能用密钥登录</b>，否则可能把自己锁在门外；' +
        "「允许 root 登录」建议保持 prohibit-password（只收密钥，不收密码）。保存时会先用 <code>sshd -t</code> 校验配置，写错不会生效。</div>" +
        '<div class="card"><h3>登录与转发<span class="grow"></span><span class="tag">sshd_config</span></h3>' +
        '<div class="grid">' + fields + "</div></div>" +
        '<div class="card"><h3>root 密码</h3>' +
        '<div class="grid two"><label class="field"><span>root 新密码</span>' +
        '<input type="password" id="rootPwd" autocomplete="new-password" placeholder="留空表示不修改"></label>' +
        '<label class="field"><span>确认 root 密码</span>' +
        '<input type="password" id="rootPwd2" autocomplete="new-password" placeholder="再输一次"></label></div>' +
        '<div class="hint">密码通过 chpasswd 写入，至少 6 位；修改后请立刻自行验证能否登录，再关掉当前会话。</div></div>';
    },
    save: function () {
      var p1 = document.getElementById("rootPwd").value;
      var p2 = document.getElementById("rootPwd2").value;
      if (p1 || p2) {
        if (p1 !== p2) { toast("两次输入的 root 密码不一致", "err"); return; }
        if (p1.length < 6) { toast("root 密码至少 6 位", "err"); return; }
      }
      var changes = collect(document.getElementById("pBody"));
      var apply = document.getElementById("chkApply").checked;
      busy(true);
      post("api/settings/ssh", { changes: changes, password: p1, apply: apply }).then(function (r) {
        busy(false);
        if (r.ok) {
          toast("SSH 设置已保存" + (apply ? "，服务已重启" : "") + (p1 ? "，root 密码已更新" : ""), "ok");
          if (r.ssh) Ssh.render(r.ssh);
        } else {
          toast("保存失败：" + (r.error || "未知错误"), "err");
        }
      });
    },
  };

  /* =====================================================================
     设备信息（PCI / USB）
     ===================================================================== */
  var Device = {
    load: function () {
      var t0 = Date.now();
      return api("api/settings/device").then(function (r) {
        if (!r.ok) { toast("读取设备信息失败：" + (r.error || "未知错误"), "err"); return; }
        Device.render(r.device, Date.now() - t0);
      });
    },
    render: function (d, ms) {
      var h = headEls();
      var pci = (d && d.pci) || [];
      var usb = (d && d.usb) || [];
      var tools = (d && d.tools) || {};
      var now = new Date();
      var p = function (n) { return (n < 10 ? "0" : "") + n; };
      h.sub.textContent = "枚举主板 PCI 设备与 USB 设备（含驱动模块），只读信息";
      setActions('<button class="btn" id="btnReload">' + icon("refresh") + "刷新</button>");
      document.getElementById("btnReload").onclick = function () { Device.load(); };

      var missing = [];
      if (!tools.lspci) missing.push("lspci（pciutils）");
      if (!tools.lsusb) missing.push("lsusb（usbutils）");

      var pciRows = pci.length ? pci.map(function (it) {
        return "<tr>" +
          '<td class="mono">' + esc(it.slot || "—") + "</td>" +
          "<td>" + esc(it.class || "—") + "</td>" +
          '<td class="wrap">' + esc(it.description || "—") + "</td>" +
          '<td class="mono">' + esc(it.device_id || "—") + "</td>" +
          '<td class="mono">' + esc(it.driver || "—") + "</td></tr>";
      }).join("") : '<tr><td colspan="5" class="empty">没有读取到 PCI 设备' + (tools.lspci ? "" : "（系统缺少 lspci）") + "</td></tr>";

      var usbRows = usb.length ? usb.map(function (it) {
        return "<tr>" +
          '<td class="mono">' + esc(it.bus || "—") + "</td>" +
          '<td class="mono">' + esc(it.device || "—") + "</td>" +
          '<td class="wrap">' + esc(it.description || "—") + "</td>" +
          '<td class="mono">' + esc(it.id || "—") + "</td>" +
          '<td class="mono">' + esc(it.driver || "—") + "</td></tr>";
      }).join("") : '<tr><td colspan="5" class="empty">没有读取到 USB 设备' + (tools.lsusb ? "" : "（系统缺少 lsusb）") + "</td></tr>";

      h.body.innerHTML =
        (missing.length
          ? '<div class="note">系统里缺少 ' + esc(missing.join("、")) + "，建议先装 <code>pciutils</code> 与 <code>usbutils</code>（安装脚本一般会自动装好），否则对应列表为空。</div>"
          : '<div class="note quiet">PCI 列表来自 <code>lspci</code>，USB 列表来自 <code>lsusb</code>，驱动名取自 sysfs。插拔设备后点「刷新」即可。</div>') +
        '<div class="card"><h3>PCI 设备<span class="grow"></span><span class="tag">' + pci.length + " 个</span></h3>" +
        '<div class="twrap"><table><thead><tr><th style="width:110px">插槽</th><th style="width:190px">类型</th><th>描述</th><th style="width:130px">设备 ID</th><th style="width:150px">驱动</th></tr></thead><tbody>' +
        pciRows + "</tbody></table></div></div>" +
        '<div class="card"><h3>USB 设备<span class="grow"></span><span class="tag">' + usb.length + " 个</span></h3>" +
        '<div class="twrap"><table><thead><tr><th style="width:80px">总线</th><th style="width:80px">设备</th><th>描述</th><th style="width:130px">设备 ID</th><th style="width:150px">驱动</th></tr></thead><tbody>' +
        usbRows + "</tbody></table></div></div>";
    },
  };


  /* =====================================================================
     屏幕设置（DRM 连接器 + 背光 / 帧缓冲开关）
     ===================================================================== */
  var Display = {
    data: null,
    load: function (silent) {
      var h = headEls();
      if (!silent && h.sub) h.sub.textContent = "正在读取显示接口…";
      return api("api/settings/display").then(function (r) {
        if (!r.ok) { if (!silent) toast("读取显示接口失败：" + (r.error || "未知错误"), "err"); return; }
        Display.data = r.display;
        Display.render();
      });
    },
    cell: function (v) { return v ? esc(v) : '<span class="dim">—</span>'; },
    render: function () {
      var h = headEls();
      var d = Display.data || {};
      var list = d.displays || [];
      setActions('<button class="btn" id="btnReload">' + icon("refresh") + "刷新</button>");
      document.getElementById("btnReload").onclick = function () { Display.load(); };

      var rows = list.map(function (it) {
        var st = it.connected ? '<span class="badge ok">已连接</span>' : '<span class="badge">未连接</span>';
        var pw = it.powered ? '<span class="badge ok">已启用</span>' : '<span class="badge">已禁用</span>';
        var act = "—";
        if (it.connected) {
          act = it.powered
            ? '<button class="btn sm" data-disp="' + esc(it.name) + '" data-on="0">关闭</button>'
            : '<button class="btn sm" data-disp="' + esc(it.name) + '" data-on="1">开启</button>';
        }
        return "<tr>" +
          '<td class="mono">' + esc(it.connector) + "</td>" +
          "<td>" + st + "</td>" +
          "<td>" + Display.cell(it.display) + "</td>" +
          "<td>" + Display.cell(it.manufacturer) + "</td>" +
          "<td>" + Display.cell(it.current_mode) + "</td>" +
          "<td>" + Display.cell(it.native_mode) + "</td>" +
          "<td>" + Display.cell(it.refresh ? it.refresh + " Hz" : "") + "</td>" +
          "<td>" + Display.cell(it.size_inch ? it.size_inch + " 英寸" : "") + "</td>" +
          "<td>" + pw + "</td>" +
          "<td>" + act + "</td>" +
          "</tr>";
      }).join("");

      var table = list.length
        ? '<div class="card pad0"><div class="twrap"><table><thead><tr>' +
          "<th>接口</th><th>状态</th><th>显示器</th><th>制造商</th><th>当前分辨率</th>" +
          "<th>原生分辨率</th><th>刷新率</th><th>尺寸</th><th>电源管理</th><th>操作</th>" +
          "</tr></thead><tbody>" + rows + "</tbody></table></div></div>"
        : '<div class="card"><div class="empty">没有检测到显示接口（/sys/class/drm 下没有连接器）。</div></div>';

      h.body.innerHTML = table +
        '<div class="note quiet">关屏走 <code>DPMS</code>（真断电，显示器会进入待机）；接口没有 dpms 时退回背光与帧缓冲。' +
        "当前分辨率取自该显卡帧缓冲的 <code>virtual_size</code>，原生分辨率与刷新率取自 EDID 首选时序。</div>";

      Array.prototype.forEach.call(document.querySelectorAll("[data-disp]"), function (b) {
        b.onclick = function () {
          var on = b.getAttribute("data-on") === "1";
          if (!on && !confirm("关闭 " + b.getAttribute("data-disp") + " 的输出？显示器会黑屏，可在同一行点「开启」恢复。")) return;
          b.disabled = true;
          post("api/settings/display", { name: b.getAttribute("data-disp"), on: on }).then(function (r) {
            b.disabled = false;
            if (r.ok) { toast(r.message || "已执行", "ok"); Display.load(true); }
            else toast("失败：" + (r.error || "未知错误"), "err");
          });
        };
      });
      var conn = list.filter(function (x) { return x.connected; }).length;
      if (h.sub) h.sub.textContent = "共 " + list.length + " 个显示接口，其中 " + conn + " 个已连接";
    },
  };

  /* =====================================================================
     代理设置
     ===================================================================== */
  var PROXY_FIELDS = [
    ["http_proxy", "HTTP 代理", "http://127.0.0.1:7890"],
    ["https_proxy", "HTTPS 代理", "http://127.0.0.1:7890"],
    ["ftp_proxy", "FTP 代理", "可留空"],
    ["socks_proxy", "SOCKS 代理", "socks5://127.0.0.1:7891"],
    ["no_proxy", "不走代理的地址", "localhost,127.0.0.1,192.168.0.0/16"],
  ];
  var PROXY_TARGETS = [
    ["apt", "APT（apt install）"],
    ["docker", "Docker（需重启 docker 生效）"],
    ["pip", "pip"],
    ["npm", "npm"],
    ["git", "git"],
  ];

  var Proxy = {
    data: null,
    load: function () {
      return api("api/settings/proxy").then(function (r) {
        if (!r.ok) { toast("读取代理设置失败：" + (r.error || "未知错误"), "err"); return; }
        Proxy.data = r.proxy_data;
        Proxy.render();
      });
    },
    render: function () {
      var h = headEls();
      var d = Proxy.data || {};
      var p = d.proxy || {};
      var t = d.targets || {};
      setActions('<span class="upd" id="updAt"></span>' +
        '<button class="btn" id="btnReload">' + icon("refresh") + "刷新</button>" +
        '<button class="btn primary" id="btnSave">' + icon("save") + "保存</button>");
      document.getElementById("btnReload").onclick = function () { Proxy.load(); };
      document.getElementById("btnSave").onclick = function () { Proxy.save(); };

      var fields = PROXY_FIELDS.map(function (f) {
        return '<label class="field"><span>' + f[1] + '</span><input type="text" data-pk="' + f[0] +
          '" placeholder="' + esc(f[2]) + '" value="' + esc(p[f[0]] || "") + '"></label>';
      }).join("");

      var targets = PROXY_TARGETS.map(function (x) {
        return '<label class="switch" style="margin-right:16px"><input type="checkbox" data-tg="' + x[0] + '"' +
          (t[x[0]] ? " checked" : "") + ">" + x[1] + "</label>";
      }).join("");

      h.body.innerHTML =
        '<div class="card"><h3>代理地址</h3>' + fields +
        '<div class="note quiet">格式必须是 <code>http://主机:端口</code>、<code>https://</code>、<code>socks5://</code> 之一；留空表示不使用该代理。</div></div>' +
        '<div class="card"><h3>应用到哪些工具</h3><div style="display:flex;flex-wrap:wrap;gap:6px 0">' + targets + "</div>" +
        '<div class="note quiet">保存会写 <code>/etc/profile.d/nas-panel-proxy.sh</code> 并同步所选工具的配置文件；Docker 与已登录的终端需要重启 / 重新登录才生效。</div></div>';
      h.sub.textContent = "配置 HTTP / HTTPS / SOCKS 代理，可选择同步到 APT、Docker、pip、npm、git";
      var u = document.getElementById("updAt");
      if (u) {
        var dt = new Date(), pp = function (n) { return (n < 10 ? "0" : "") + n; };
        u.textContent = "更新于 " + pp(dt.getHours()) + ":" + pp(dt.getMinutes()) + ":" + pp(dt.getSeconds());
      }
    },
    save: function () {
      var proxy = {}, targets = {};
      Array.prototype.forEach.call(document.querySelectorAll("[data-pk]"), function (i) {
        proxy[i.getAttribute("data-pk")] = i.value.trim();
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-tg]"), function (i) {
        targets[i.getAttribute("data-tg")] = i.checked;
      });
      busy(true);
      post("api/settings/proxy", { proxy: proxy, targets: targets }).then(function (r) {
        busy(false);
        if (!r.ok) { toast("保存失败：" + (r.error || "未知错误"), "err"); return; }
        toast(r.message || "已保存", "ok");
        if (r.proxy_data) { Proxy.data = r.proxy_data; Proxy.render(); }
      });
    },
  };

  /* =====================================================================
     进程管理（刷新 + 自动刷新开关）
     ===================================================================== */
  var Proc = {
    timer: null,
    auto: true,
    q: "",
    rows: [],
    load: function (silent) {
      var t0 = Date.now();
      return api("api/settings/process").then(function (r) {
        if (!r.ok) {
          Proc.err = r.error || "未知错误";
          Proc.rows = [];
          if (silent && document.getElementById("procRows")) Proc.paint();
          else Proc.render(Date.now() - t0);
          if (!silent) toast("读取进程失败：" + Proc.err, "err");
          return;
        }
        Proc.err = "";
        Proc.rows = (r.process && r.process.processes) || [];
        if (silent && document.getElementById("procRows")) Proc.paint(Date.now() - t0);
        else Proc.render(Date.now() - t0);
      });
    },
    startAuto: function () {
      Proc.stopAuto();
      Proc.timer = setInterval(function () { Proc.load(true); }, 5000);
    },
    stopAuto: function () {
      if (Proc.timer) { clearInterval(Proc.timer); Proc.timer = null; }
    },
    filtered: function () {
      var q = Proc.q.toLowerCase();
      if (!q) return Proc.rows;
      return Proc.rows.filter(function (p) {
        return (p.pid + " " + p.user + " " + p.comm + " " + p.cmd).toLowerCase().indexOf(q) >= 0;
      });
    },
    rowsHtml: function () {
      var list = Proc.filtered();
      if (Proc.err) return '<tr><td colspan="7" class="empty">读取失败：' + esc(Proc.err) + "</td></tr>";
      if (!list.length) return '<tr><td colspan="7" class="empty">没有匹配的进程</td></tr>';
      return list.map(function (p) {
        var cpu = parseFloat(p.cpu) || 0;
        var cls = cpu >= 50 ? ' style="color:var(--c-danger)"' : (cpu >= 10 ? ' style="color:var(--c-warn)"' : "");
        return "<tr>" +
          '<td class="mono">' + esc(p.pid) + "</td>" +
          "<td>" + esc(p.user) + "</td>" +
          '<td class="mono"' + cls + ">" + esc(p.cpu) + "%</td>" +
          '<td class="mono">' + esc(p.mem) + "%</td>" +
          '<td class="mono">' + esc(p.rss_mb) + " MB</td>" +
          '<td class="cmd" title="' + esc(p.cmd) + '">' + esc(p.cmd) + "</td>" +
          '<td><button class="btn btn-mini" data-term="' + esc(p.pid) + '">结束</button>' +
          '<button class="btn btn-mini" data-kill="' + esc(p.pid) + '">强制</button></td></tr>';
      }).join("");
    },
    bindRows: function () {
      var self = this;
      Array.prototype.forEach.call(document.querySelectorAll("[data-term]"), function (b) {
        b.onclick = function () { self.signal(b.getAttribute("data-term"), "term"); };
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-kill]"), function (b) {
        b.onclick = function () { self.signal(b.getAttribute("data-kill"), "kill"); };
      });
    },
    signal: function (pid, sig) {
      if (!window.confirm("确定向 PID " + pid + " 发送 " + sig.toUpperCase() + " 信号？")) return;
      post("api/settings/process", { pid: pid, signal: sig }).then(function (r) {
        if (r.ok) { toast(r.message || "已发送", "ok"); Proc.load(true); }
        else toast("失败：" + (r.error || "未知错误"), "err");
      });
    },
    paint: function (ms) {
      var tb = document.getElementById("procRows");
      if (tb) { tb.innerHTML = Proc.rowsHtml(); Proc.bindRows(); }
      var c = document.getElementById("procCount");
      if (c) c.textContent = Proc.filtered().length + " / " + Proc.rows.length + " 个";
      Proc.stamp(ms);
    },
    stamp: function (ms) {
      var el = document.getElementById("updAt");
      if (!el) return;
      var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
      el.textContent = "更新于 " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()) +
        (ms === undefined ? "" : "（" + (ms / 1000).toFixed(2) + "s）");
    },
    render: function (ms) {
      var h = headEls();
      setActions('<span class="upd" id="updAt"></span>' +
        '<label class="switch"><input type="checkbox" id="chkAuto"' + (Proc.auto ? " checked" : "") + ">自动刷新</label>" +
        '<button class="btn" id="btnReload">' + icon("refresh") + "刷新</button>");
      document.getElementById("btnReload").onclick = function () { Proc.load(false); };
      var chk = document.getElementById("chkAuto");
      chk.onchange = function () {
        Proc.auto = chk.checked;
        try { localStorage.setItem("nasdash_proc_autorefresh", Proc.auto ? "1" : "0"); } catch (e) {}
        if (Proc.auto) { Proc.startAuto(); toast("已开启自动刷新（每 5 秒）", "ok"); }
        else { Proc.stopAuto(); toast("已关闭自动刷新", "ok"); }
      };

      h.body.innerHTML =
        '<div class="card"><h3>进程列表<span class="grow"></span><span class="tag" id="procCount"></span></h3>' +
        '<div class="toolbar"><input type="search" id="procQ" placeholder="搜索 PID / 用户 / 命令…" value="' + esc(Proc.q) + '"></div>' +
        '<div class="twrap"><table><thead><tr><th style="width:80px">PID</th><th style="width:110px">用户</th>' +
        '<th style="width:80px">CPU</th><th style="width:80px">内存</th><th style="width:100px">驻留</th>' +
        '<th>命令</th><th style="width:130px">操作</th></tr></thead><tbody id="procRows">' + Proc.rowsHtml() + "</tbody></table></div>" +
        '<div class="note quiet">数据来自 <code>ps -eo</code>，按 CPU 占用从高到低排序。CPU% 是占整机全部核心的比例（已按核数换算，单进程最高 100%，跟任务管理器口径一致）。「结束」发 SIGTERM（让进程自己收尾），「强制」发 SIGKILL（数据可能丢）。系统关键进程请谨慎操作。</div></div>';
      var q = document.getElementById("procQ");
      q.oninput = function () { Proc.q = q.value; Proc.paint(); };
      Proc.bindRows();
      Proc.paint(ms);
      h.sub.textContent = "按 CPU 占用排序显示系统进程，可结束或强制终止";
      if (Proc.auto) Proc.startAuto();
    },
  };

  /* =====================================================================
     服务管理（刷新 + 自动刷新开关）
     ===================================================================== */
  var Svc = {
    timer: null,
    auto: true,
    q: "",
    rows: [],
    load: function (silent) {
      var t0 = Date.now();
      return api("api/settings/service").then(function (r) {
        if (!r.ok) {
          Svc.err = r.error || "未知错误";
          Svc.rows = [];
          if (silent && document.getElementById("svcRows")) Svc.paint();
          else Svc.render(Date.now() - t0);
          if (!silent) toast("读取服务列表失败：" + Svc.err, "err");
          return;
        }
        Svc.err = "";
        Svc.rows = (r.service && r.service.services) || [];
        if (silent && document.getElementById("svcRows")) Svc.paint(Date.now() - t0);
        else Svc.render(Date.now() - t0);
      });
    },
    startAuto: function () {
      Svc.stopAuto();
      Svc.timer = setInterval(function () { Svc.load(true); }, 8000);
    },
    stopAuto: function () {
      if (Svc.timer) { clearInterval(Svc.timer); Svc.timer = null; }
    },
    filtered: function () {
      var q = Svc.q.toLowerCase();
      if (!q) return Svc.rows;
      return Svc.rows.filter(function (x) {
        return (x.unit + " " + x.desc).toLowerCase().indexOf(q) >= 0;
      });
    },
    rowsHtml: function () {
      var list = Svc.filtered();
      if (Svc.err) return '<tr><td colspan="5" class="empty">读取失败：' + esc(Svc.err) + "</td></tr>";
      if (!list.length) return '<tr><td colspan="5" class="empty">没有匹配的服务</td></tr>';
      return list.map(function (x) {
        var running = x.active === "active";
        var badge = running
          ? '<span class="badge ok">运行中</span>'
          : (x.active === "failed" ? '<span class="badge b-err">失败</span>' : '<span class="badge">已停止</span>');
        var en = x.enabled === "enabled" ? "开机自启" : (x.enabled === "disabled" ? "不自启" : esc(x.enabled));
        var acts = running
          ? '<button class="btn btn-mini" data-act="stop" data-unit="' + esc(x.unit) + '">停止</button>' +
            '<button class="btn btn-mini" data-act="restart" data-unit="' + esc(x.unit) + '">重启</button>'
          : '<button class="btn btn-mini" data-act="start" data-unit="' + esc(x.unit) + '">启动</button>';
        acts += '<button class="btn btn-mini" data-act="' + (x.enabled === "enabled" ? "disable" : "enable") +
          '" data-unit="' + esc(x.unit) + '">' + (x.enabled === "enabled" ? "取消自启" : "设为自启") + "</button>";
        return "<tr>" +
          '<td class="mono">' + esc(x.unit) + "</td>" +
          "<td>" + badge + "</td>" +
          "<td>" + en + "</td>" +
          '<td class="desc" title="' + esc(x.desc) + '">' + esc(x.desc || "—") + "</td>" +
          "<td>" + acts + "</td></tr>";
      }).join("");
    },
    bindRows: function () {
      var self = this;
      Array.prototype.forEach.call(document.querySelectorAll("[data-act]"), function (b) {
        b.onclick = function () {
          var act = b.getAttribute("data-act"), unit = b.getAttribute("data-unit");
          if (["stop", "restart"].indexOf(act) >= 0 && !window.confirm("确定对 " + unit + " 执行 " + act + "？")) return;
          b.disabled = true;
          post("api/settings/service", { unit: unit, action: act }).then(function (r) {
            b.disabled = false;
            if (r.ok) { toast(r.message || "已执行", "ok"); setTimeout(function () { self.load(true); }, 600); }
            else toast("失败：" + (r.error || "未知错误"), "err");
          });
        };
      });
    },
    paint: function (ms) {
      var tb = document.getElementById("svcRows");
      if (tb) { tb.innerHTML = Svc.rowsHtml(); Svc.bindRows(); }
      var c = document.getElementById("svcCount");
      if (c) {
        var run = Svc.rows.filter(function (x) { return x.active === "active"; }).length;
        c.textContent = "运行中 " + run + " / 共 " + Svc.rows.length;
      }
      var el = document.getElementById("updAt");
      if (el) {
        var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
        el.textContent = "更新于 " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()) +
          (ms === undefined ? "" : "（" + (ms / 1000).toFixed(2) + "s）");
      }
    },
    render: function (ms) {
      var h = headEls();
      setActions('<span class="upd" id="updAt"></span>' +
        '<label class="switch"><input type="checkbox" id="chkAuto"' + (Svc.auto ? " checked" : "") + ">自动刷新</label>" +
        '<button class="btn" id="btnReload">' + icon("refresh") + "刷新</button>");
      document.getElementById("btnReload").onclick = function () { Svc.load(false); };
      var chk = document.getElementById("chkAuto");
      chk.onchange = function () {
        Svc.auto = chk.checked;
        try { localStorage.setItem("nasdash_svc_autorefresh", Svc.auto ? "1" : "0"); } catch (e) {}
        if (Svc.auto) { Svc.startAuto(); toast("已开启自动刷新（每 8 秒）", "ok"); }
        else { Svc.stopAuto(); toast("已关闭自动刷新", "ok"); }
      };

      h.body.innerHTML =
        '<div class="card"><h3>systemd 服务<span class="grow"></span><span class="tag" id="svcCount"></span></h3>' +
        '<div class="toolbar"><input type="search" id="svcQ" placeholder="搜索服务名 / 描述…" value="' + esc(Svc.q) + '"></div>' +
        '<div class="twrap"><table><thead><tr><th style="width:250px">服务</th><th style="width:100px">状态</th>' +
        '<th style="width:100px">自启</th><th>描述</th><th style="width:230px">操作</th></tr></thead>' +
        '<tbody id="svcRows">' + Svc.rowsHtml() + "</tbody></table></div>" +
        '<div class="note quiet">直接操作 systemd，等同在 SSH 里跑 <code>systemctl start/stop/restart/enable/disable</code>。停掉 sshd、网络、fnOS 自身服务可能导致失联，请确认后再点。</div></div>';
      var q = document.getElementById("svcQ");
      q.oninput = function () { Svc.q = q.value; Svc.paint(); };
      Svc.bindRows();
      Svc.paint(ms);
      h.sub.textContent = "查看 systemd 服务状态，可启动 / 停止 / 重启 / 开机自启";
      if (Svc.auto) Svc.startAuto();
    },
  };

  /* ---------- 启动 ---------- */
  var panel = document.body.getAttribute("data-panel");
  if (panel === "cpu") {
    try {
      if (localStorage.getItem("nasdash_cpu_autorefresh") === "0") Gov.auto = false;
    } catch (e) {}
  }
  if (panel === "process") {
    try { if (localStorage.getItem("nasdash_proc_autorefresh") === "0") Proc.auto = false; } catch (e) {}
  }
  if (panel === "service") {
    try { if (localStorage.getItem("nasdash_svc_autorefresh") === "0") Svc.auto = false; } catch (e) {}
  }
  var mod = panel === "power" ? Power
    : panel === "cpu" ? Gov
      : panel === "ssh" ? Ssh
        : panel === "device" ? Device
          : panel === "display" ? Display
            : panel === "proxy" ? Proxy
              : panel === "process" ? Proc
                : panel === "service" ? Svc
                  : Boot;
  mod.load();
})();
