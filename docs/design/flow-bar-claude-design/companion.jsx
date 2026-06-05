// Best Input — companion app windows: Onboarding (Accessibility) + Settings

function Switch({ on, onClick, accent }) {
  return <div className={"swi" + (on ? " on" : "") + (accent ? " accentsw" : "")} onClick={onClick}></div>;
}

// ---------------- ONBOARDING ----------------
function Onboarding({ granted, onGrant, onClose, onOpenSettings }) {
  return (
    <div className="win onb-win">
      <div className="titlebar">
        <div className="traffic"><span className="tl r" onClick={onClose}></span><span className="tl y"></span><span className="tl g"></span></div>
        <span className="tb-title">Best Input</span>
      </div>
      <div className="onb-body">
        <div className="onb-icon">B</div>
        <h1 className="onb-title">还差一步即可使用</h1>
        <p className="onb-sub">Best Input 需要 <b style={{ color: "var(--text-1)" }}>辅助功能（Accessibility）</b> 权限，才能在任意 app 中工作。仅此一项权限，无需添加系统输入源。</p>

        <div className="onb-perm">
          <div className="pp-head">
            <span className="pp-ic"><IconAccess /></span>
            <span>
              <div className="pp-t">辅助功能 · Accessibility</div>
              <div className="pp-d">隐私与安全性 › 辅助功能</div>
            </span>
            <span className="pp-state">
              {granted
                ? <span className="pp-badge granted"><span className="pd"></span>已授权</span>
                : <span className="pp-badge denied"><span className="pd"></span>未授权</span>}
            </span>
          </div>
          <div className="pp-why">
            <div className="why-row"><span className="wn">01</span>读取当前聚焦的文本框，确认光标位置。</div>
            <div className="why-row"><span className="wn">02</span>把 Flow 浮层定位到屏幕边缘的正确一侧。</div>
            <div className="why-row"><span className="wn">03</span>将选定文本粘贴回原来的光标处。</div>
          </div>
        </div>

        {!granted && (
          <div className="sysmini">
            <div className="sm-bar">
              <span className="tl r"></span><span className="tl y"></span><span className="tl g"></span>
              <span className="sm-path">系统设置 › 隐私与安全性 › 辅助功能</span>
            </div>
            <div className="sm-list">
              <div className="sm-app hl">
                <span className="ic">B</span>
                <span className="nm">Best Input</span>
                <Switch on={false} accent onClick={onGrant} />
              </div>
            </div>
          </div>
        )}

        <div className="onb-actions">
          {granted ? (
            <button className="btn primary block" onClick={onClose}>开始使用 <span className="kbd" style={{ marginLeft: 6 }}>⌥</span><span className="kbd">Space</span></button>
          ) : (
            <>
              <button className="btn primary block" onClick={onGrant}>打开“辅助功能”设置</button>
              <button className="btn ghost block" onClick={onOpenSettings}>稍后在设置中完成</button>
            </>
          )}
        </div>
        <div className="onb-foot">Best Input 不会上传你的输入内容 · 解码在本地或你指定的引擎完成</div>
      </div>
    </div>
  );
}

// ---------------- SETTINGS ----------------
const ENGINES = [
  { key: "local", ic: "L", name: "本地服务 · Local", meta: "bundled · 端侧拼音解码", state: "up", label: "运行中" },
  { key: "deepseek", ic: "D", name: "DeepSeek V4 Flash", meta: "云端 · 低延迟改写", state: "up", label: "已连接" },
  { key: "ollama", ic: "O", name: "Ollama", meta: "localhost:11434 · qwen2.5", state: "idle", label: "未运行" },
  { key: "lmstudio", ic: "M", name: "LM Studio", meta: "localhost:1234", state: "warn", label: "无响应" },
];

function SettingsWindow({
  section, setSection, recording, onRecord,
  engine, setEngine, rewriteMode, setRewriteMode, count, setCount,
  clipboard, setClipboard, granted, onGrant, onClose, autoDelay, setAutoDelay,
}) {
  const sections = [
    { k: "general", ic: <IconGeneral />, t: "通用" },
    { k: "engine", ic: <IconEngine />, t: "引擎" },
    { k: "rewrite", ic: <IconRewrite />, t: "改写与候选" },
    { k: "perm", ic: <IconAccess />, t: "权限" },
  ];

  return (
    <div className="win set-win">
      <div className="titlebar">
        <div className="traffic"><span className="tl r" onClick={onClose}></span><span className="tl y"></span><span className="tl g"></span></div>
        <span className="tb-title">Best Input 设置</span>
      </div>
      <div className="set-body">
        <div className="set-side">
          {sections.map((s) => (
            <div key={s.k} className={"ss-item" + (section === s.k ? " active" : "")} onClick={() => setSection(s.k)}>
              <span className="ic">{s.ic}</span>{s.t}
            </div>
          ))}
          <div className="ss-foot">Best Input 1.0 (build 248)<br />macOS 14.0+</div>
        </div>

        <div className="set-pane scroll">
          {section === "general" && (
            <>
              <h2 className="pane-title">通用</h2>
              <div className="set-group">
                <div className="gl">触发</div>
                <div className="set-card">
                  <div className="set-row">
                    <span className="rl"><span className="t">全局快捷键</span><span className="d">在任意 app 的文本框唤起 Flow Input</span></span>
                    <span className="rc">
                      <div className={"shortcut-rec" + (recording ? " recording" : "")} onClick={onRecord}>
                        {recording
                          ? <span className="rec-hint">请按下组合键…</span>
                          : <><span className="kbd">⌥</span><span className="kbd">Space</span></>}
                      </div>
                    </span>
                  </div>
                  <div className="set-row">
                    <span className="rl"><span className="t">指示器位置</span><span className="d">根据光标自动选择屏幕上/下边缘</span></span>
                    <span className="rc">
                      <div className="seg">
                        <button className="on">自动</button>
                        <button>顶部</button>
                        <button>底部</button>
                      </div>
                    </span>
                  </div>
                </div>
              </div>
              <div className="set-group">
                <div className="gl">启动</div>
                <div className="set-card">
                  <div className="set-row">
                    <span className="rl"><span className="t">登录时启动</span><span className="d">开机后在菜单栏静默运行</span></span>
                    <span className="rc"><Switch on={true} accent onClick={() => {}} /></span>
                  </div>
                  <div className="set-row">
                    <span className="rl"><span className="t">在菜单栏显示图标</span></span>
                    <span className="rc"><Switch on={true} accent onClick={() => {}} /></span>
                  </div>
                </div>
              </div>
            </>
          )}

          {section === "engine" && (
            <>
              <h2 className="pane-title">引擎</h2>
              <div className="set-group">
                <div className="gl">解码 / 改写后端</div>
                <div className="set-card">
                  <div className="engine-list">
                    {ENGINES.map((e) => (
                      <div key={e.key} className={"engine-row" + (engine === e.key ? " on" : "")} onClick={() => setEngine(e.key)}>
                        <span className="radio"></span>
                        <span className="ei">{e.ic}</span>
                        <span><div className="en-name">{e.name}</div><div className="en-meta">{e.meta}</div></span>
                        <span className="en-state"><span className={"d " + e.state}></span>{e.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="set-group">
                <div className="gl">连接</div>
                <div className="set-card">
                  <div className="set-row">
                    <span className="rl"><span className="t">解码超时</span><span className="d">超时后回退到本地服务</span></span>
                    <span className="rc"><div className="nselect">800 ms <span className="chev">▾</span></div></span>
                  </div>
                  <div className="set-row">
                    <span className="rl"><span className="t">离线时回退本地</span></span>
                    <span className="rc"><Switch on={true} accent onClick={() => {}} /></span>
                  </div>
                </div>
              </div>
            </>
          )}

          {section === "rewrite" && (
            <>
              <h2 className="pane-title">改写与候选</h2>
              <div className="set-group">
                <div className="gl">Rewrite 触发方式</div>
                <div className="set-card">
                  <div className="set-row">
                    <span className="rl"><span className="t">触发</span><span className="d">何时生成整段改写候选</span></span>
                    <span className="rc">
                      <div className="seg">
                        <button className={rewriteMode === "manual" ? "on" : ""} onClick={() => setRewriteMode("manual")}>手动</button>
                        <button className={rewriteMode === "auto" ? "on" : ""} onClick={() => setRewriteMode("auto")}>暂停后自动</button>
                        <button className={rewriteMode === "off" ? "on" : ""} onClick={() => setRewriteMode("off")}>关闭</button>
                      </div>
                    </span>
                  </div>
                  {rewriteMode === "auto" && (
                    <div className="set-row">
                      <span className="rl"><span className="t">暂停阈值</span><span className="d">停止输入多久后触发改写</span></span>
                      <span className="rc"><div className="nselect">{autoDelay} ms <span className="chev">▾</span></div></span>
                    </div>
                  )}
                </div>
              </div>
              <div className="set-group">
                <div className="gl">候选</div>
                <div className="set-card">
                  <div className="set-row">
                    <span className="rl"><span className="t">候选数量</span><span className="d">每组显示的候选项数，对应数字键 1–{count}</span></span>
                    <span className="rc">
                      <div className="stepper">
                        <button onClick={() => setCount(Math.max(3, count - 1))}>−</button>
                        <span className="val">{count}</span>
                        <button onClick={() => setCount(Math.min(5, count + 1))}>+</button>
                      </div>
                    </span>
                  </div>
                  <div className="set-row">
                    <span className="rl"><span className="t">提交首选键</span><span className="d">Enter 提交 Decode #1，⌘Enter 提交 Rewrite #1</span></span>
                    <span className="rc"><div className="nselect">默认 <span className="chev">▾</span></div></span>
                  </div>
                </div>
              </div>
              <div className="set-group">
                <div className="gl">粘贴策略</div>
                <div className="set-card">
                  <div className="set-row">
                    <span className="rl"><span className="t">写回方式</span><span className="d">把候选文本送回原 app 的方式</span></span>
                    <span className="rc">
                      <div className="seg">
                        <button className={clipboard === "preserve" ? "on" : ""} onClick={() => setClipboard("preserve")}>保留剪贴板</button>
                        <button className={clipboard === "replace" ? "on" : ""} onClick={() => setClipboard("replace")}>直接替换</button>
                      </div>
                    </span>
                  </div>
                  <div className="set-row">
                    <span className="rl"><span className="t">写回后恢复剪贴板</span><span className="d">用 ⌘V 粘贴后还原你原本的剪贴板内容</span></span>
                    <span className="rc"><Switch on={clipboard === "preserve"} accent onClick={() => setClipboard(clipboard === "preserve" ? "replace" : "preserve")} /></span>
                  </div>
                </div>
              </div>
            </>
          )}

          {section === "perm" && (
            <>
              <h2 className="pane-title">权限</h2>
              <div className="set-group">
                <div className="gl">系统权限</div>
                <div className="set-card">
                  <div className={"perm-banner " + (granted ? "ok" : "no")}>
                    <span className="pb-ic"><IconAccess /></span>
                    <span className="rl">
                      <span className="t">辅助功能 · Accessibility {granted ? "已授权" : "未授权"}</span>
                      <span className="d">用于读取聚焦输入框、定位浮层、把结果粘贴回原 app。</span>
                    </span>
                    <span className="rc">
                      {granted
                        ? <span className="pp-badge granted"><span className="pd"></span>已授权</span>
                        : <button className="btn primary" style={{ height: 30 }} onClick={onGrant}>去授权</button>}
                    </span>
                  </div>
                </div>
              </div>
              <div className="set-group">
                <div className="gl">隐私</div>
                <div className="set-card">
                  <div className="set-row">
                    <span className="rl"><span className="t">不记录输入内容</span><span className="d">原始字母与候选仅在内存中处理</span></span>
                    <span className="rc"><Switch on={true} accent onClick={() => {}} /></span>
                  </div>
                  <div className="set-row">
                    <span className="rl"><span className="t">发送匿名崩溃报告</span></span>
                    <span className="rc"><Switch on={false} onClick={() => {}} /></span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { Onboarding, SettingsWindow, Switch });
