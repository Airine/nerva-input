// Best Input — app orchestration, state machine, keyboard model, tweaks

const { useState, useEffect, useRef, useCallback } = React;

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "theme": "dark",
  "accent": "neutral",
  "count": 5,
  "edge": "auto",
  "density": "regular",
  "rewriteMode": "auto",
  "rawTreatment": "segmented"
}/*EDITMODE-END*/;

const ACCENTS = [
  { key: "neutral", label: "中性" },
  { key: "#0a84ff", label: "蓝" },
  { key: "#30d158", label: "绿" },
  { key: "#bf5af2", label: "紫" },
  { key: "#ff9f0a", label: "橙" },
];

function accentStyle(accent, theme) {
  if (accent === "neutral" || !accent) return {};
  return {
    "--accent": accent,
    "--accent-on": "#ffffff",
    "--accent-soft": `color-mix(in oklab, ${accent} 16%, transparent)`,
    "--accent-ring": `color-mix(in oklab, ${accent} 55%, transparent)`,
  };
}

const ENGINE_LABEL = {
  local: "本地服务", deepseek: "DeepSeek V4 Flash", ollama: "Ollama", lmstudio: "LM Studio",
};

function App() {
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);

  // verification hook: localStorage 'bi_demo' = panel | bar | onboarding | settings
  const demo = (typeof localStorage !== "undefined" && localStorage.getItem("bi_demo")) || null;

  // ---- companion / app state ----
  const [granted, setGranted] = useState(demo === "onboarding" ? false : true);
  const [statusOpen, setStatusOpen] = useState(false);
  const [openWin, setOpenWin] = useState(demo === "onboarding" ? "onboarding" : demo === "settings" ? "settings" : null); // null | 'onboarding' | 'settings'
  const [setSection, _setSection] = useState("rewrite");
  const [recording, setRecording] = useState(false);
  const [engine, setEngine] = useState("deepseek");
  const [clipboard, setClipboard] = useState("preserve");
  const [autoDelay] = useState(450);

  // ---- flow overlay state ----
  const [phase, setPhase] = useState(demo === "panel" ? "panel" : demo === "bar" ? "typing" : "hidden"); // hidden | armed | typing | panel
  const [raw, setRaw] = useState(demo === "panel" || demo === "bar" ? RAW_INPUT : "");
  const [beat, setBeat] = useState(false);
  const [activeGroup, setActiveGroup] = useState("decode");
  const [selIndex, setSelIndex] = useState(0);
  const [rewriteState, setRewriteState] = useState(demo === "panel" ? "ready" : "idle"); // idle | loading | ready | off

  // ---- chat field ----
  const [fieldFocused, setFieldFocused] = useState(true);
  const [draft, setDraft] = useState("");
  const [flash, setFlash] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(false);

  const timers = useRef([]);
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; timers.current.intv && clearInterval(timers.current.intv); };
  const after = (ms, fn) => { const id = setTimeout(fn, ms); timers.current.push(id); return id; };

  const decode = DECODE.slice(0, t.count);
  const rewrite = REWRITE.slice(0, t.count);
  const edgeOverride = (typeof localStorage !== "undefined" && localStorage.getItem("bi_edge")) || null;
  const edge = edgeOverride || (t.edge === "auto" ? "top" : t.edge);
  const engineName = ENGINE_LABEL[engine] || "本地服务";

  // ---------- flow lifecycle ----------
  const cancelFlow = useCallback(() => {
    clearTimers();
    setPhase("hidden"); setRaw(""); setActiveGroup("decode"); setSelIndex(0);
  }, []);

  const enterPanel = useCallback(() => {
    setPhase("panel"); setActiveGroup("decode"); setSelIndex(0);
    if (t.rewriteMode === "off") setRewriteState("off");
    else if (t.rewriteMode === "auto") {
      setRewriteState("loading");
      after(800, () => setRewriteState("ready"));
    } else {
      setRewriteState("idle");
    }
  }, [t.rewriteMode]);

  const startTyping = useCallback(() => {
    setPhase("typing"); setRaw("");
    let i = 0;
    const full = RAW_INPUT;
    const intv = setInterval(() => {
      i += 1;
      setRaw(full.slice(0, i));
      setBeat(true); after(120, () => setBeat(false));
      if (i >= full.length) {
        clearInterval(intv);
        after(280, enterPanel);
      }
    }, 34);
    timers.current.intv = intv;
  }, [enterPanel]);

  const armFlow = useCallback(() => {
    setOpenWin(null); setStatusOpen(false);
    setHintDismissed(true); setFieldFocused(true);
    setPhase("armed"); setRaw("");
    // auto-begin the demo typing shortly after arming
    after(620, () => { setPhase((p) => p === "armed" ? "typing" : p); });
  }, []);

  // when phase flips to typing via armFlow's timeout, kick the stream
  useEffect(() => {
    if (phase === "typing" && raw === "") startTyping();
    // eslint-disable-next-line
  }, [phase]);

  // ---------- commit / insert ----------
  const commit = useCallback((group, index) => {
    const item = group === "rewrite" ? rewrite[index] : decode[index];
    if (!item) return;
    const text = item.struct ? item.struct.join("；") : item.text;
    clearTimers();
    setPhase("hidden"); setRaw("");
    setDraft(text); setFlash(true); setFieldFocused(true);
    after(650, () => setFlash(false));
  }, [decode, rewrite]);

  const generateRewrite = useCallback(() => {
    setRewriteState("loading");
    after(750, () => { setRewriteState("ready"); setActiveGroup("rewrite"); setSelIndex(0); });
  }, []);

  // ---------- global keyboard ----------
  useEffect(() => {
    const onKey = (e) => {
      // global trigger
      if (e.altKey && (e.code === "Space" || e.key === " ")) {
        e.preventDefault();
        if (phase === "hidden") armFlow(); else cancelFlow();
        return;
      }
      if (phase === "hidden") return;

      if (e.key === "Escape") { e.preventDefault(); cancelFlow(); return; }

      if (phase === "panel") {
        const max = t.count - 1;
        if (e.key === "Tab") {
          e.preventDefault();
          setActiveGroup((g) => g === "decode" ? "rewrite" : "decode");
          setSelIndex(0);
          return;
        }
        if (e.key === "ArrowDown") { e.preventDefault(); setSelIndex((i) => Math.min(max, i + 1)); return; }
        if (e.key === "ArrowUp") { e.preventDefault(); setSelIndex((i) => Math.max(0, i - 1)); return; }
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          if (rewriteState === "ready") commit("rewrite", 0); else generateRewrite();
          return;
        }
        if (e.key === "Enter") { e.preventDefault(); commit("decode", 0); return; }
        if ((e.key === "r" || e.key === "R") && (e.metaKey || e.ctrlKey)) { e.preventDefault(); generateRewrite(); return; }
        if (/^[1-9]$/.test(e.key)) {
          const d = parseInt(e.key, 10);
          if (d <= t.count) {
            e.preventDefault();
            if (activeGroup === "rewrite") {
              if (rewriteState === "ready") commit("rewrite", d - 1);
            } else {
              commit("decode", d - 1);
            }
          }
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, activeGroup, selIndex, rewriteState, t.count, armFlow, cancelFlow, commit, generateRewrite]);

  // ---------- recorder demo ----------
  const onRecord = () => {
    setRecording(true);
    after(1400, () => setRecording(false));
  };

  const root = useRef(null);

  return (
    <div className={"bi-root" + (demo ? " nomotion" : "")} data-theme={t.theme} data-density={t.density} style={accentStyle(t.accent, t.theme)} ref={root}>
      <div className={"desktop" + (openWin ? " dimmed" : "")}>
        <MenuBar
          flowOn={true}
          engine={engineName}
          statusOpen={statusOpen}
          onToggleStatus={() => setStatusOpen((s) => !s)}
        />
        {statusOpen && (
          <StatusMenu
            engine={engineName}
            onSettings={() => { setStatusOpen(false); setOpenWin("settings"); }}
            onOnboarding={() => { setStatusOpen(false); setOpenWin("onboarding"); }}
            onClose={() => setStatusOpen(false)}
          />
        )}

        <ChatApp
          focused={fieldFocused && phase === "hidden"}
          composing={phase !== "hidden"}
          draft={draft}
          onFocusField={() => { setFieldFocused(true); }}
          showHint={!hintDismissed && phase === "hidden" && !openWin && !draft}
          fieldFlash={flash}
        />

        <FlowOverlay
          phase={phase}
          edge={edge}
          raw={raw}
          beat={beat}
          rawTreatment={t.rawTreatment}
          engine={engineName}
          decode={decode}
          rewrite={rewrite}
          rewriteMode={t.rewriteMode}
          rewriteState={rewriteState}
          activeGroup={activeGroup}
          selIndex={selIndex}
          onPick={commit}
          onGenerate={generateRewrite}
        />

        {openWin === "onboarding" && (
          <Onboarding
            granted={granted}
            onGrant={() => setGranted(true)}
            onClose={() => setOpenWin(null)}
            onOpenSettings={() => setOpenWin("settings")}
          />
        )}
        {openWin === "settings" && (
          <SettingsWindow
            section={setSection} setSection={_setSection}
            recording={recording} onRecord={onRecord}
            engine={engine} setEngine={setEngine}
            rewriteMode={t.rewriteMode} setRewriteMode={(v) => setTweak("rewriteMode", v)}
            count={t.count} setCount={(v) => setTweak("count", v)}
            clipboard={clipboard} setClipboard={setClipboard}
            granted={granted} onGrant={() => setGranted(true)}
            autoDelay={autoDelay}
            onClose={() => setOpenWin(null)}
          />
        )}

        <Dock onChat={() => {}} onSettings={() => setOpenWin("settings")} />
      </div>

      {/* prototype scene chrome (not part of the product UI) */}
      <ProtoBar
        phase={phase}
        openWin={openWin}
        onFlow={() => { setOpenWin(null); phase === "hidden" ? armFlow() : cancelFlow(); }}
        onReplay={() => { cancelFlow(); setDraft(""); after(60, armFlow); }}
        onOnboarding={() => { cancelFlow(); setOpenWin("onboarding"); }}
        onSettings={() => { cancelFlow(); setOpenWin("settings"); }}
      />

      <Tweaks t={t} setTweak={setTweak} />
    </div>
  );
}

// ---------- prototype navigation bar ----------
function ProtoBar({ phase, openWin, onFlow, onReplay, onOnboarding, onSettings }) {
  const here = openWin || "flow";
  return (
    <div style={{
      position: "fixed", left: 14, bottom: 14, zIndex: 90,
      display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap",
      padding: 5, borderRadius: 11,
      background: "rgba(20,20,24,.66)", backdropFilter: "blur(20px)",
      WebkitBackdropFilter: "blur(20px)", border: ".5px solid rgba(255,255,255,.12)",
      boxShadow: "0 8px 24px rgba(0,0,0,.4)", fontFamily: "var(--ui)",
    }}>
      <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: ".8px", color: "rgba(255,255,255,.36)", textTransform: "uppercase", padding: "0 4px 0 6px", fontFamily: "var(--mono)" }}>原型</span>
      {[
        { k: "flow", t: "Flow Input", on: onFlow },
        { k: "onboarding", t: "权限引导", on: onOnboarding },
        { k: "settings", t: "设置", on: onSettings },
      ].map((s) => (
        <button key={s.k} onClick={s.on} style={{
          font: "inherit", fontSize: 12, fontWeight: 500, cursor: "pointer", whiteSpace: "nowrap",
          padding: "5px 11px", borderRadius: 7, border: "none",
          background: here === s.k ? "rgba(255,255,255,.16)" : "transparent",
          color: here === s.k ? "#fff" : "rgba(255,255,255,.62)",
        }}>{s.t}</button>
      ))}
      <div style={{ width: ".5px", height: 18, background: "rgba(255,255,255,.16)", margin: "0 2px" }}></div>
      <button onClick={onReplay} title="重播 Flow 演示" style={{
        font: "inherit", fontSize: 12, fontWeight: 500, cursor: "pointer", whiteSpace: "nowrap",
        padding: "5px 11px", borderRadius: 7, border: "none",
        background: "rgba(255,255,255,.10)", color: "rgba(255,255,255,.82)",
        display: "inline-flex", alignItems: "center", gap: 5,
      }}>▶ 重播</button>
    </div>
  );
}

// ---------- tweaks panel ----------
function Tweaks({ t, setTweak }) {
  return (
    <TweaksPanel>
      <TweakSection label="外观" />
      <TweakRadio label="主题" value={t.theme} options={["dark", "light"]} onChange={(v) => setTweak("theme", v)} />
      <TweakRow label="强调色">
        <div style={{ display: "flex", gap: 7 }}>
          {ACCENTS.map((a) => {
            const active = t.accent === a.key;
            const bg = a.key === "neutral"
              ? "conic-gradient(#f4f4f6 0 50%, #1d1d1f 50% 100%)"
              : a.key;
            return (
              <button key={a.key} onClick={() => setTweak("accent", a.key)} title={a.label} style={{
                width: 22, height: 22, borderRadius: "50%", cursor: "pointer", padding: 0,
                background: bg,
                border: active ? "2px solid #fff" : "1px solid rgba(255,255,255,.25)",
                boxShadow: active ? "0 0 0 2px rgba(0,0,0,.5)" : "none",
              }}></button>
            );
          })}
        </div>
      </TweakRow>
      <TweakRadio label="Flow Bar 尺寸" value={t.density} options={["compact", "regular", "comfy"]} onChange={(v) => setTweak("density", v)} />

      <TweakSection label="浮层行为" />
      <TweakRadio label="指示器边缘" value={t.edge} options={["auto", "top", "bottom"]} onChange={(v) => setTweak("edge", v)} />
      <TweakRadio label="原始字母呈现" value={t.rawTreatment} options={["segmented", "plain", "caret"]} onChange={(v) => setTweak("rawTreatment", v)} />
      <TweakSlider label="候选数量" value={t.count} min={3} max={5} step={1} onChange={(v) => setTweak("count", v)} />
      <TweakRadio label="Rewrite 触发" value={t.rewriteMode} options={["manual", "auto", "off"]} onChange={(v) => setTweak("rewriteMode", v)} />
    </TweaksPanel>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
