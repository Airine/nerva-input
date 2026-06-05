// Best Input — faux macOS desktop: menu bar, dock, chat app window

function Clock() {
  return <span className="mb-clock">周四 14:32</span>;
}

function MenuBar({ flowOn, engine, onToggleStatus, statusOpen }) {
  return (
    <div className="menubar">
      <span className="mb-apple"></span>
      <span className="mb-title">Chat</span>
      <span className="mb-item">文件</span>
      <span className="mb-item">编辑</span>
      <span className="mb-item">显示</span>
      <span className="mb-item">对话</span>
      <span className="mb-right">
        <span
          className={"mb-status" + (statusOpen ? " on" : "")}
          onClick={onToggleStatus}
          title="Best Input"
        >
          <span className="mb-glyph">B</span>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: flowOn ? "var(--good)" : "var(--text-3)", boxShadow: flowOn ? "0 0 6px var(--good)" : "none" }}></span>
        </span>
        <span style={{ opacity: .82, display: "inline-flex" }}><IconBattery /></span>
        <span style={{ opacity: .82, display: "inline-flex" }}><IconWifi /></span>
        <Clock />
      </span>
    </div>
  );
}

function StatusMenu({ engine, onSettings, onOnboarding, onClose }) {
  return (
    <div className="statusmenu" onMouseLeave={onClose}>
      <div className="sm-head"><span className="sm-dot" style={{ background: "var(--good)", boxShadow: "0 0 6px var(--good)" }}></span>Flow Input 已就绪</div>
      <div className="sm-row" onClick={onClose}>触发 Flow Input<span className="sm-k">⌥Space</span></div>
      <div className="sm-sep"></div>
      <div className="sm-head"><span className="sm-dot" style={{ background: "var(--good)" }}></span>引擎 · {engine}</div>
      <div className="sm-row" onClick={onSettings}>设置…<span className="sm-k">⌘,</span></div>
      <div className="sm-row" onClick={onOnboarding}>权限与引导…</div>
      <div className="sm-sep"></div>
      <div className="sm-row" onClick={onClose}>退出 Best Input<span className="sm-k">⌘Q</span></div>
    </div>
  );
}

function Dock({ onChat, onSettings }) {
  const apps = [
    { ic: <DockFinder />, bg: "linear-gradient(160deg,#5b9dff,#2f6bdb)", t: "Finder" },
    { ic: <DockChat />, bg: "linear-gradient(160deg,#5ee06a,#27b14c)", t: "Chat", onClick: onChat, run: true },
    { ic: <DockNotes />, bg: "linear-gradient(160deg,#ffd34d,#f0a32a)", t: "Notes" },
    { ic: <DockCode />, bg: "linear-gradient(160deg,#9b8cff,#6a55d8)", t: "Code" },
    { ic: <DockBrowser />, bg: "linear-gradient(160deg,#7fd3ff,#3aa0e0)", t: "Browser" },
  ];
  return (
    <div className="dock">
      {apps.map((a, i) => (
        <div className="dapp" key={i} style={{ background: a.bg }} title={a.t} onClick={a.onClick}>
          <span style={{ color: "#fff", display: "inline-flex" }}>{a.ic}</span>
          {a.run && <span className="run-dot"></span>}
        </div>
      ))}
      <div className="dsep"></div>
      <div className="dapp bi" title="Best Input · 设置" onClick={onSettings}>B<span className="run-dot"></span></div>
    </div>
  );
}

// ---------- Chat app ----------
const THREAD = [
  { who: "in", t: "实验跑完了吗？昨天那版分词改动" },
  { who: "out", t: "跑完了，我把对比贴一下" },
  { who: "in", t: "好，主要看跟 baseline 的差距" },
];

function ChatApp({ focused, draft, composing, onFocusField, showHint, fieldFlash }) {
  return (
    <div className="win chat-win">
      <div className="titlebar">
        <div className="traffic"><span className="tl r"></span><span className="tl y"></span><span className="tl g"></span></div>
        <span className="tb-title">林一帆</span>
      </div>
      <div className="chat-body">
        <div className="chat-side scroll">
          <div className="cs-search"><IconSearch /> 搜索</div>
          {[
            { nm: "林一帆", pv: "好，主要看跟 baseline 的差距", c: "#e0654f", active: true },
            { nm: "评测小组", pv: "周报已更新", c: "#4f8fe0" },
            { nm: "赵岭", pv: "辛苦了 👍", c: "#5bbf6a" },
            { nm: "Ops", pv: "服务已重启", c: "#9b7fe0" },
          ].map((c, i) => (
            <div className={"ci" + (c.active ? " active" : "")} key={i}>
              <span className="av" style={{ background: c.c }}>{c.nm[0]}</span>
              <span className="col">
                <div className="nm">{c.nm}</div>
                <div className="pv">{c.pv}</div>
              </span>
            </div>
          ))}
        </div>
        <div className="chat-main">
          <div className="chat-head">
            <span className="av" style={{ background: "#e0654f" }}>林</span>
            <span><div className="nm">林一帆</div><div className="st">在线</div></span>
          </div>
          <div className="chat-thread scroll">
            <div className="msg-day">今天</div>
            {THREAD.map((m, i) => (
              <div className={"msg " + m.who} key={i}>{renderMixed(m.t, "th" + i)}</div>
            ))}
          </div>
          <div className="composer">
            <div
              className={"field" + (focused ? " focused" : "") + (fieldFlash ? " flash" : "")}
              onClick={onFocusField}
              style={{ position: "relative" }}
            >
              {draft
                ? <span className="draft">{renderMixed(draft, "dr")}</span>
                : !composing && <span className="ph">输入消息…</span>}
              {(focused || composing) && <span className="typed-cursor"></span>}
              {showHint && (
                <div className="field-hint">
                  光标已就位。按 <span className="kbd">⌥</span><span className="kbd">Space</span> 唤起 <b>Flow Input</b>，直接敲英文字母即可。
                </div>
              )}
            </div>
            <div className={"send" + (draft ? " ready" : "")}>↑</div>
          </div>
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { MenuBar, StatusMenu, Dock, ChatApp });
