/* NAS控制面板 · 副屏分享设置页（share.html）
   独立脚本：仅负责分享令牌 / 只读端口 / 嵌入选项的读写，不包含任何控制操作。 */
(function () {
  "use strict";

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
  function post(body) {
    return api("api/share/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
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

  // 父页面 iframe 高度自适应（与 settings.js 同一协议）
  var PANEL = "share", lastH = 0;
  function postHeight() {
    var h = Math.max(document.documentElement.scrollHeight || 0, document.body ? document.body.scrollHeight : 0);
    if (!h || Math.abs(h - lastH) < 2) return;
    lastH = h;
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ __panelH: h, __panel: PANEL }, "*");
      }
    } catch (e) {}
  }
  window.addEventListener("load", postHeight);
  window.addEventListener("resize", postHeight);
  setInterval(postHeight, 1200);

  var $ = function (id) { return document.getElementById(id); };
  var lastCfg = null;

  function fmtExpire(ts) {
    if (!ts) return "长期有效";
    var d = new Date(ts * 1000);
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return "有效期至 " + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  function render(cfg) {
    lastCfg = cfg || {};
    $("enabled").checked = !!cfg.enabled;
    $("port").value = cfg.port || 9810;
    $("refresh").value = cfg.refresh_sec || 5;
    $("allowEmbed").checked = cfg.allow_embed !== false;
    $("origins").value = (cfg.frame_origins || []).join("\n");
    var mods = cfg.modules || [];
    Array.prototype.forEach.call(document.querySelectorAll("#mods input"), function (cb) {
      cb.checked = mods.indexOf(cb.value) >= 0;
    });

    var badge = $("stateBadge");
    if (cfg.enabled && cfg.expired) {
      badge.className = "badge err"; badge.textContent = "链接已过期";
    } else if (cfg.enabled && cfg.error) {
      badge.className = "badge err"; badge.textContent = "端口启动失败";
    } else if (cfg.enabled && cfg.running) {
      badge.className = "badge ok"; badge.textContent = "运行中 · 端口 " + cfg.port;
    } else if (cfg.enabled) {
      badge.className = "badge warn"; badge.textContent = "已启用但未监听";
    } else {
      badge.className = "badge"; badge.textContent = "已关闭";
    }

    $("linkTag").textContent = cfg.has_token ? fmtExpire(cfg.expires_at) : "未生成";

    var list = $("linkList"), empty = $("linkEmpty");
    if (cfg.urls && cfg.urls.length) {
      empty.style.display = "none";
      list.style.display = "block";
      list.innerHTML = cfg.urls.map(function (u) {
        return '<div class="sh-url-row">' +
          '<span class="badge">' + esc(u.ip) + '</span>' +
          '<input type="text" readonly value="' + esc(u.url) + '" data-url="' + esc(u.url) + '">' +
          '<button class="btn sm" data-copy="' + esc(u.url) + '">复制</button>' +
          '</div>';
      }).join("");
      Array.prototype.forEach.call(list.querySelectorAll("[data-copy]"), function (btn) {
        btn.addEventListener("click", function () { copyText(btn.getAttribute("data-copy"), btn); });
      });
    } else {
      list.style.display = "none";
      list.innerHTML = "";
      empty.style.display = "block";
      empty.textContent = cfg.enabled
        ? "正在生成链接…若端口启动失败，请检查端口占用或防火墙。"
        : "开启服务并保存后，这里会生成可直接打开的大屏链接。";
    }

    if (cfg.error) {
      $("formErr").textContent = "监听错误：" + cfg.error;
    } else {
      $("formErr").textContent = "";
    }
    postHeight();
  }

  function copyText(text, btn) {
    function done() {
      var old = btn.textContent; btn.textContent = "已复制";
      setTimeout(function () { btn.textContent = old; }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallback(); });
    } else { fallback(); }
    function fallback() {
      var inp = document.createElement("input");
      inp.value = text; document.body.appendChild(inp); inp.select();
      try { document.execCommand("copy"); done(); } catch (e) { toast("复制失败，请手动选择链接复制", "err"); }
      document.body.removeChild(inp);
    }
  }

  function collect(action) {
    var mods = [];
    Array.prototype.forEach.call(document.querySelectorAll("#mods input:checked"), function (cb) {
      mods.push(cb.value);
    });
    var payload = {
      action: action || "save",
      enabled: $("enabled").checked,
      port: parseInt($("port").value, 10),
      refresh_sec: parseInt($("refresh").value, 10),
      allow_embed: $("allowEmbed").checked,
      frame_origins: $("origins").value,
      modules: mods
    };
    var exp = $("expires").value;
    if (exp !== "") payload.expires_days = parseInt(exp, 10);
    return payload;
  }

  var saving = false;
  function save(action, confirmMsg) {
    if (saving) return;
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    saving = true;
    var btns = document.querySelectorAll(".js-save,#btnRotate,#btnRevoke");
    Array.prototype.forEach.call(btns, function (b) { b.disabled = true; });
    post(collect(action)).then(function (j) {
      saving = false;
      Array.prototype.forEach.call(btns, function (b) { b.disabled = false; });
      if (j && j.ok) {
        render(j.config);
        toast(j.message || "已保存");
      } else {
        toast((j && j.error) || "保存失败", "err");
        if (j && j.config) render(j.config);
      }
      postHeight();
    });
  }

  function load() {
    api("api/share/config").then(function (j) {
      if (j && j.ok) { render(j.config); }
      else {
        $("stateBadge").className = "badge err";
        $("stateBadge").textContent = "加载失败";
        $("linkEmpty").textContent = (j && j.error) || "无法读取分享配置（需要管理员权限）。";
      }
      postHeight();
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll(".js-save"), function (b) {
    b.addEventListener("click", function () { save("save"); });
  });
  $("btnRotate").addEventListener("click", function () {
    save("rotate", "重置后旧链接立即失效，需要把新链接重新配置到副屏 / 第三方面板。确定重置？");
  });
  $("btnRevoke").addEventListener("click", function () {
    if (saving) return;
    if (!window.confirm("将清空令牌并关闭分享端口，所有已分享链接立即失效。确定？")) return;
    saving = true;
    post({ action: "revoke" }).then(function (j) {
      saving = false;
      if (j && j.ok) { render(j.config); toast(j.message || "已吊销"); }
      else { toast((j && j.error) || "操作失败", "err"); }
    });
  });

  // 跟随父页面明暗主题
  try {
    var t = parent.document.documentElement.getAttribute("data-theme");
    if (t) document.documentElement.setAttribute("data-theme", t);
  } catch (e) {}

  load();
})();
