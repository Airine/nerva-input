// Best Input — Flow overlay: collapsed indicator + expanded candidate panel

function ComposeGlyph() {
  return (
    <span className="compose-glyph" aria-hidden="true">
      <i></i><i></i><i></i><i></i>
    </span>
  );
}

// ---- Collapsed indicator / Flow Bar ----
function FlowBar({ phase, raw, rawTreatment, beat }) {
  const armed = phase === "armed";
  // build preview content
  let preview;
  if (armed) {
    preview = <span className="bar-label">Flow Input · 开始输入</span>;
  } else if (rawTreatment === "segmented") {
    // show with subtle spaces between guessed segments
    preview = (
      <span className="bar-preview">
        <span className="seg">{raw.replace(/ /g, "\u2002")}</span>
        <span className="bar-caret"></span>
      </span>
    );
  } else {
    preview = (
      <span className="bar-preview">
        <span className="seg">{raw}</span>
        <span className="bar-caret"></span>
      </span>
    );
  }

  const showCount = !armed && (rawTreatment === "caret" || rawTreatment === "segmented");

  return (
    <div className={"flow-surface flow-bar" + (armed ? " armed" : "")}>
      <ComposeGlyph />
      {preview}
      <span className="bar-count">
        {!armed && <span className={"ks-pulse" + (beat ? " beat" : "")}></span>}
        {showCount && <span className="bar-len">{raw.replace(/\s/g, "").length}</span>}
        {armed && <span className="bar-esc">esc</span>}
      </span>
    </div>
  );
}

// ---- raw stream shown in the panel header ----
function RawHead({ rawTreatment }) {
  if (rawTreatment === "segmented") {
    return (
      <span className="head-raw seg-mode">
        {RAW_SEGMENTS.map((s, i) => (
          <span className={"rseg " + s.k} key={i}>{s.v}</span>
        ))}
      </span>
    );
  }
  return <span className="head-raw"><span className="rseg plain">{RAW_INPUT}</span></span>;
}

// ---- a single candidate row ----
function Cand({ n, item, primary, selected, onPick }) {
  return (
    <div
      className={"cand" + (primary ? " primary" : "") + (selected ? " sel" : "")}
      onClick={onPick}
      role="option"
      aria-selected={selected}
    >
      <span className="num">{n}</span>
      <span className="txt">
        {item.struct
          ? item.struct.map((l, i) => <span className="struct" key={i}>· {renderMixed(l, "s" + n + i)}</span>)
          : renderMixed(item.text, "c" + n)}
      </span>
      {!primary && (item.meta ? <span className="meta">{item.meta}</span> : item.tag ? <span className="meta">{item.tag}</span> : null)}
    </div>
  );
}

// ---- expanded candidate panel ----
function CandidatePanel({
  rawTreatment, engine, decode, rewrite, rewriteMode, rewriteState,
  activeGroup, selIndex, onPick, onGenerate,
}) {
  return (
    <div className="flow-surface flow-panel" role="listbox" aria-label="候选">
      <div className="panel-head">
        <ComposeGlyph />
        <RawHead rawTreatment={rawTreatment} />
        <span className="head-engine"><span className="dot"></span>{engine}</span>
      </div>

      <div className="panel-scroll scroll">
      {/* DECODE / RERANK */}
      <div className={"cand-group" + (activeGroup === "decode" ? " active" : "")}>
        <div className="group-head">
          <span className="group-title">Decode · 候选</span>
          <span className="group-tag">原始字母 → 中英混排</span>
          <span className="group-active-pill">
            {activeGroup === "decode"
              ? <><span className="ind"></span>当前组</>
              : <><span className="tabk"><span className="kbd">Tab</span></span></>}
          </span>
        </div>
        {decode.map((it, i) => (
          <Cand
            key={i}
            n={i + 1}
            item={it}
            primary={i === 0}
            selected={activeGroup === "decode" && selIndex === i}
            onPick={() => onPick("decode", i)}
          />
        ))}
      </div>

      {/* REWRITE */}
      <div className={"cand-group" + (activeGroup === "rewrite" ? " active" : "")}>
        <div className="group-head">
          <span className="group-title">Rewrite · 改写</span>
          <span className="group-tag">对首选结果整段润色</span>
          <span className="group-active-pill">
            {activeGroup === "rewrite"
              ? <><span className="ind"></span>当前组</>
              : <><span className="tabk"><span className="kbd">Tab</span></span></>}
          </span>
        </div>

        {rewriteMode === "off" ? (
          <div className="rewrite-off">
            Rewrite 已关闭
            <span className="gen-btn" onClick={onGenerate}><span className="kbd">⌘</span><span className="kbd">R</span> 生成一次</span>
          </div>
        ) : rewriteState === "loading" ? (
          <div className="rewrite-loading">
            <span className="sk"><i></i><i></i><i></i></span>
            正在改写首选结果…
          </div>
        ) : rewriteState === "idle" ? (
          <div className="rewrite-off">
            输入暂停后自动改写
            <span className="gen-btn" onClick={onGenerate}><span className="kbd">⌘</span><span className="kbd">R</span> 立即生成</span>
          </div>
        ) : (
          rewrite.map((it, i) => (
            <Cand
              key={i}
              n={i + 1}
              item={it}
              primary={false}
              selected={activeGroup === "rewrite" && selIndex === i}
              onPick={() => onPick("rewrite", i)}
            />
          ))
        )}
      </div>
      </div>

      {/* keyboard hints */}
      <div className="panel-hints">
        <span className="hint"><span className="keys"><span className="kbd">↵</span></span><b>提交首选</b></span>
        <span className="hint-sep"></span>
        <span className="hint"><span className="keys"><span className="kbd">⌘</span><span className="kbd">↵</span></span><b>提交 Rewrite</b></span>
        <span className="hint-sep"></span>
        <span className="hint"><span className="keys"><span className="kbd">Tab</span></span>切换组</span>
        <span className="hint-sep"></span>
        <span className="hint"><span className="keys"><span className="kbd">1</span><span style={{color:'var(--text-4)'}}>–</span><span className="kbd">5</span></span>选择</span>
        <span className="hint-sep"></span>
        <span className="hint"><span className="keys"><span className="kbd">esc</span></span>取消</span>
      </div>
    </div>
  );
}

// ---- overlay wrapper: positions to top/bottom edge ----
function FlowOverlay(props) {
  const { phase, edge } = props;
  if (phase === "hidden") return null;
  return (
    <div className="flow-layer">
      <div className={"flow-anchor edge-" + edge}>
        {phase === "panel"
          ? <CandidatePanel {...props} />
          : <FlowBar {...props} />}
      </div>
    </div>
  );
}

Object.assign(window, { FlowOverlay, ComposeGlyph });
