(function () {
  "use strict";
  var script = document.currentScript;
  if (!script) return;
  var widgetKey = script.getAttribute("data-ava-widget");
  if (!widgetKey) return;
  var origin = "";
  try {
    origin = new URL(script.src, window.location.href).origin;
  } catch (e) {
    return;
  }
  if (window.__avaWidgetLoaded) return;
  window.__avaWidgetLoaded = true;

  var storagePrefix = "ava_widget_" + widgetKey + "_";
  function store(key, value) {
    try {
      if (value === null) localStorage.removeItem(storagePrefix + key);
      else localStorage.setItem(storagePrefix + key, value);
    } catch (e) {}
  }
  function load(key) {
    try {
      return localStorage.getItem(storagePrefix + key);
    } catch (e) {
      return null;
    }
  }
  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return "v_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }

  var state = {
    config: null,
    open: false,
    conversationId: load("conversationId"),
    visitorId: load("visitorId") || uuid(),
    messages: [],
    sending: false,
    handedOver: false,
    lastMessageId: 0,
  };
  store("visitorId", state.visitorId);

  var host = document.createElement("div");
  host.id = "ava-widget-root";
  host.style.cssText = "position:fixed;z-index:2147483000;bottom:20px;right:20px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;";
  document.body.appendChild(host);

  var shadow = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
  function el(tag, style, text) {
    var node = document.createElement(tag);
    if (style) node.style.cssText = style;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderMessage(role, content) {
    var wrap = el("div", "display:flex;margin:6px 0;justify-content:" + (role === "user" ? "flex-end" : "flex-start") + ";");
    var bubble = el(
      "div",
      "max-width:80%;padding:9px 12px;border-radius:14px;font-size:13px;line-height:1.45;white-space:pre-wrap;word-break:break-word;" +
        (role === "user"
          ? "background:" + (state.config ? state.config.primaryColor : "#0f766e") + ";color:#fff;border-bottom-right-radius:4px;"
          : role === "agent"
          ? "background:#ecfeff;color:#155e75;border:1px solid #a5f3fc;border-bottom-left-radius:4px;"
          : "background:#f1f5f9;color:#0f172a;border-bottom-left-radius:4px;"),
      content
    );
    wrap.appendChild(bubble);
    return wrap;
  }

  var root = el("div", "");
  shadow.appendChild(root);

  function render() {
    root.innerHTML = "";
    var cfg = state.config;
    if (!cfg) return;
    var color = cfg.primaryColor || "#0f766e";
    var dark = cfg.theme === "dark";
    var panelBg = dark ? "#0f172a" : "#ffffff";
    var textColor = dark ? "#e2e8f0" : "#0f172a";
    var muted = dark ? "#94a3b8" : "#64748b";
    var border = dark ? "#1e293b" : "#e2e8f0";

    if (!state.open) {
      var launcher = el(
        "button",
        "border:0;border-radius:999px;height:56px;min-width:56px;padding:0 18px;cursor:pointer;background:" + color +
          ";color:#fff;font-weight:700;font-size:14px;box-shadow:0 10px 30px rgba(15,23,42,.25);display:flex;align-items:center;gap:8px;",
        "💬 Chat"
      );
      launcher.setAttribute("aria-label", "Open chat");
      launcher.onclick = function () {
        state.open = true;
        render();
      };
      root.appendChild(launcher);
      return;
    }

    var panel = el(
      "div",
      "width:340px;max-width:calc(100vw - 32px);height:500px;max-height:calc(100vh - 40px);background:" + panelBg +
        ";border:1px solid " + border + ";border-radius:18px;box-shadow:0 20px 60px rgba(15,23,42,.28);display:flex;flex-direction:column;overflow:hidden;"
    );

    var header = el(
      "div",
      "padding:12px 14px;background:" + color + ";color:#fff;display:flex;align-items:center;justify-content:space-between;gap:8px;"
    );
    var titleWrap = el("div", "min-width:0;");
    titleWrap.appendChild(el("div", "font-size:14px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;", cfg.widgetTitle || cfg.name || "Chat with us"));
    titleWrap.appendChild(el("div", "font-size:11px;opacity:.85;margin-top:2px;", state.handedOver ? "Human agent connected" : "AI assistant"));
    header.appendChild(titleWrap);
    var closeBtn = el("button", "border:0;background:rgba(255,255,255,.18);color:#fff;width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:16px;line-height:1;", "×");
    closeBtn.setAttribute("aria-label", "Close chat");
    closeBtn.onclick = function () {
      state.open = false;
      render();
    };
    header.appendChild(closeBtn);
    panel.appendChild(header);

    var list = el("div", "flex:1;overflow-y:auto;padding:12px 14px;background:" + panelBg + ";");
    if (state.messages.length === 0) {
      list.appendChild(renderMessage("assistant", cfg.welcomeMessage || "Hi! How can I help you today?"));
    } else {
      state.messages.forEach(function (m) {
        list.appendChild(renderMessage(m.role === "agent" ? "agent" : m.role === "user" ? "user" : "assistant", m.content));
      });
    }
    if (state.sending) list.appendChild(renderMessage("assistant", "…"));
    panel.appendChild(list);

    if (state.messages.length === 0 && cfg.suggestedQuestions && cfg.suggestedQuestions.length) {
      var suggestions = el("div", "padding:0 14px 8px;display:flex;flex-wrap:wrap;gap:6px;background:" + panelBg + ";");
      cfg.suggestedQuestions.slice(0, 4).forEach(function (q) {
        var chip = el(
          "button",
          "border:1px solid " + border + ";background:transparent;color:" + textColor + ";font-size:11px;border-radius:999px;padding:5px 9px;cursor:pointer;",
          q
        );
        chip.onclick = function () {
          send(q);
        };
        suggestions.appendChild(chip);
      });
      panel.appendChild(suggestions);
    }

    var form = el("form", "display:flex;gap:8px;padding:10px 12px;border-top:1px solid " + border + ";background:" + panelBg + ";");
    var input = el(
      "input",
      "flex:1;min-width:0;border:1px solid " + border + ";background:" + (dark ? "#1e293b" : "#f8fafc") + ";color:" + textColor +
        ";border-radius:10px;padding:9px 11px;font-size:13px;outline:none;"
    );
    input.placeholder = state.handedOver ? "Message the team…" : "Type your message…";
    input.maxLength = 2000;
    input.setAttribute("aria-label", "Message");
    var sendBtn = el(
      "button",
      "border:0;border-radius:10px;background:" + color + ";color:#fff;font-size:13px;font-weight:600;padding:0 14px;cursor:pointer;",
      "Send"
    );
    sendBtn.type = "submit";
    sendBtn.disabled = state.sending;
    if (state.sending) sendBtn.style.opacity = "0.6";
    form.appendChild(input);
    form.appendChild(sendBtn);
    form.onsubmit = function (event) {
      event.preventDefault();
      var value = input.value.trim();
      if (!value || state.sending) return;
      input.value = "";
      send(value);
    };
    panel.appendChild(form);
    root.appendChild(panel);
    list.scrollTop = list.scrollHeight;
    input.focus();
  }

  function send(text) {
    if (state.sending) return;
    state.messages.push({ role: "user", content: text });
    state.sending = true;
    render();
    fetch(origin + "/api/v1/widget/" + encodeURIComponent(widgetKey) + "/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        conversationId: state.conversationId || null,
        visitorId: state.visitorId,
        pageUrl: window.location.href,
      }),
    })
      .then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error((data && data.error && data.error.message) || "Request failed");
          return data;
        });
      })
      .then(function (data) {
        if (data.conversationId) {
          if (state.conversationId !== data.conversationId) state.lastMessageId = 0;
          state.conversationId = data.conversationId;
          store("conversationId", data.conversationId);
        }
        state.handedOver = Boolean(data.handedOver);
        if (data.handedOver || data.reply) {
          state.messages.push({ role: "assistant", content: data.reply || data.message || "A member of our team will be with you shortly." });
        } else if (data.message) {
          state.messages.push({ role: "assistant", content: data.message });
        }
        state.sending = false;
        render();
        if (state.handedOver) startPolling();
      })
      .catch(function (error) {
        state.sending = false;
        state.messages.push({ role: "assistant", content: "Sorry, something went wrong: " + error.message });
        render();
      });
  }

  var pollTimer = null;
  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(function () {
      if (!state.conversationId) return;
      fetch(
        origin +
          "/api/v1/widget/" +
          encodeURIComponent(widgetKey) +
          "/conversations/" +
          encodeURIComponent(state.conversationId) +
          "?visitorId=" +
          encodeURIComponent(state.visitorId) +
          "&sinceId=" +
          state.lastMessageId
      )
        .then(function (res) {
          return res.ok ? res.json() : null;
        })
        .then(function (data) {
          if (!data) return;
          state.handedOver = Boolean(data.handedOver);
          var messages = data.messages || [];
          messages.forEach(function (m) {
            state.lastMessageId = Math.max(state.lastMessageId, Number(m.id) || 0);
            if (m.role === "agent") {
              state.messages.push({ role: "agent", content: m.content });
            }
          });
          if (messages.length) render();
        })
        .catch(function () {});
    }, 4000);
  }

  fetch(origin + "/api/v1/widget/" + encodeURIComponent(widgetKey) + "/config", { headers: { Accept: "application/json" } })
    .then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok) throw new Error((data && data.error && data.error.message) || "Widget unavailable");
        return data;
      });
    })
    .then(function (data) {
      state.config = data.config;
      if (!state.config) return;
      render();
      if (state.conversationId) {
        fetch(
          origin +
            "/api/v1/widget/" +
            encodeURIComponent(widgetKey) +
            "/conversations/" +
            encodeURIComponent(state.conversationId) +
            "?visitorId=" +
            encodeURIComponent(state.visitorId) +
            "&sinceId=0"
        )
          .then(function (res) {
            if (!res.ok) {
              state.conversationId = null;
              store("conversationId", null);
              return null;
            }
            return res.json();
          })
          .then(function (data) {
            if (!data) return;
            state.handedOver = Boolean(data.handedOver);
            state.messages = (data.messages || []).map(function (m) {
              state.lastMessageId = Math.max(state.lastMessageId, Number(m.id) || 0);
              return { role: m.role === "agent" ? "agent" : m.role === "user" ? "user" : "assistant", content: m.content };
            });
            render();
            if (state.handedOver) startPolling();
          })
          .catch(function () {});
      }
    })
    .catch(function () {
      if (host.parentNode) host.parentNode.removeChild(host);
    });
})();
