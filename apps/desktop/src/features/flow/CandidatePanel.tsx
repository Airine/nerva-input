import type {
  FlowCandidate,
  FlowGroup,
  RawSegment,
  RewriteState
} from "./types";
import { ComposeGlyph } from "./ComposeGlyph";
import { renderMixed } from "./renderMixed";

type CandidatePanelProps = {
  raw: string;
  rawSegments: RawSegment[];
  engine: string;
  decode: FlowCandidate[];
  rewrite: FlowCandidate[];
  rewriteState: RewriteState;
  activeGroup: FlowGroup;
  selectedIndex: number;
  onPick: (group: FlowGroup, index: number) => void;
  onGenerateRewrite: () => void;
};

function RawHead({
  raw,
  rawSegments
}: {
  raw: string;
  rawSegments: RawSegment[];
}) {
  if (rawSegments.length > 0) {
    return (
      <span className="head-raw seg-mode">
        {rawSegments.map((segment, index) => (
          <span className={`rseg ${segment.kind}`} key={`${segment.value}-${index}`}>
            {segment.value}
          </span>
        ))}
      </span>
    );
  }

  return (
    <span className="head-raw">
      <span className="rseg plain">{raw}</span>
    </span>
  );
}

function CandidateRow({
  number,
  item,
  primary,
  selected,
  onPick
}: {
  number: number;
  item: FlowCandidate;
  primary: boolean;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <button
      className={`cand${primary ? " primary" : ""}${selected ? " sel" : ""}`}
      onClick={onPick}
      role="option"
      aria-selected={selected}
      type="button"
    >
      <span className="num">{number}</span>
      <span className="txt">
        {item.struct
          ? item.struct.map((line, index) => (
              <span className="struct" key={`${item.id}-struct-${index}`}>
                · {renderMixed(line, `${item.id}-struct-${index}`)}
              </span>
            ))
          : renderMixed(item.text, item.id)}
      </span>
      {!primary && item.meta ? <span className="meta">{item.meta}</span> : null}
      {!primary && !item.meta && item.tag ? (
        <span className="meta">{item.tag}</span>
      ) : null}
    </button>
  );
}

function GroupHeader({
  active,
  title,
  tag
}: {
  active: boolean;
  title: string;
  tag: string;
}) {
  return (
    <div className="group-head">
      <span className="group-title">{title}</span>
      <span className="group-tag">{tag}</span>
      <span className="group-active-pill">
        {active ? (
          <>
            <span className="ind" />
            当前组
          </>
        ) : (
          <span className="tabk">
            <span className="kbd">Tab</span>
          </span>
        )}
      </span>
    </div>
  );
}

export function CandidatePanel({
  raw,
  rawSegments,
  engine,
  decode,
  rewrite,
  rewriteState,
  activeGroup,
  selectedIndex,
  onPick,
  onGenerateRewrite
}: CandidatePanelProps) {
  return (
    <div className="flow-surface flow-panel" role="listbox" aria-label="候选">
      <div className="panel-head">
        <ComposeGlyph />
        <RawHead raw={raw} rawSegments={rawSegments} />
        <span className="head-engine">
          <span className="dot" />
          {engine}
        </span>
      </div>

      <div className="panel-scroll scroll">
        <div className={`cand-group${activeGroup === "decode" ? " active" : ""}`}>
          <GroupHeader
            active={activeGroup === "decode"}
            title="Decode · 候选"
            tag="原始字母 → 中英混排"
          />
          {decode.map((candidate, index) => (
            <CandidateRow
              key={candidate.id}
              number={index + 1}
              item={candidate}
              primary={index === 0}
              selected={activeGroup === "decode" && selectedIndex === index}
              onPick={() => onPick("decode", index)}
            />
          ))}
        </div>

        <div className={`cand-group${activeGroup === "rewrite" ? " active" : ""}`}>
          <GroupHeader
            active={activeGroup === "rewrite"}
            title="Rewrite · 改写"
            tag="对首选结果整段润色"
          />
          {rewriteState === "off" ? (
            <div className="rewrite-off">
              Rewrite 已关闭
              <button className="gen-btn" onClick={onGenerateRewrite} type="button">
                <span className="kbd">⌘</span>
                <span className="kbd">R</span>
                生成一次
              </button>
            </div>
          ) : rewriteState === "loading" ? (
            <div className="rewrite-loading">
              <span className="sk">
                <i />
                <i />
                <i />
              </span>
              正在改写首选结果…
            </div>
          ) : rewriteState === "idle" ? (
            <div className="rewrite-off">
              输入暂停后自动改写
              <button className="gen-btn" onClick={onGenerateRewrite} type="button">
                <span className="kbd">⌘</span>
                <span className="kbd">R</span>
                立即生成
              </button>
            </div>
          ) : (
            rewrite.map((candidate, index) => (
              <CandidateRow
                key={candidate.id}
                number={index + 1}
                item={candidate}
                primary={false}
                selected={activeGroup === "rewrite" && selectedIndex === index}
                onPick={() => onPick("rewrite", index)}
              />
            ))
          )}
        </div>
      </div>

      <div className="panel-hints">
        <span className="hint">
          <span className="keys">
            <span className="kbd">↵</span>
          </span>
          <b>提交首选</b>
        </span>
        <span className="hint-sep" />
        <span className="hint">
          <span className="keys">
            <span className="kbd">⌘</span>
            <span className="kbd">↵</span>
          </span>
          <b>提交 Rewrite</b>
        </span>
        <span className="hint-sep" />
        <span className="hint">
          <span className="keys">
            <span className="kbd">Tab</span>
          </span>
          切换组
        </span>
        <span className="hint-sep" />
        <span className="hint">
          <span className="keys">
            <span className="kbd">1</span>
            <span className="kbd">5</span>
          </span>
          选择
        </span>
        <span className="hint-sep" />
        <span className="hint">
          <span className="keys">
            <span className="kbd">esc</span>
          </span>
          取消
        </span>
      </div>
    </div>
  );
}
