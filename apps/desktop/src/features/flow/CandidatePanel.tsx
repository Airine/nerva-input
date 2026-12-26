import { memo, useCallback } from "react";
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

const RawHead = memo(function RawHead({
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
});

const CandidateRow = memo(function CandidateRow({
  number,
  item,
  primary,
  selected,
  group,
  index,
  onPick
}: {
  number: number;
  item: FlowCandidate;
  primary: boolean;
  selected: boolean;
  group: FlowGroup;
  index: number;
  onPick: (group: FlowGroup, index: number) => void;
}) {
  const handlePick = useCallback(() => onPick(group, index), [group, index, onPick]);

  return (
    <button
      className={`cand${primary ? " primary" : ""}${selected ? " sel" : ""}`}
      onClick={handlePick}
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
});

const GroupHeader = memo(function GroupHeader({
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
});

type CandidateGroupsProps = Pick<
  CandidatePanelProps,
  | "decode"
  | "rewrite"
  | "rewriteState"
  | "activeGroup"
  | "selectedIndex"
  | "onPick"
  | "onGenerateRewrite"
>;

const CandidateGroups = memo(function CandidateGroups({
  decode,
  rewrite,
  rewriteState,
  activeGroup,
  selectedIndex,
  onPick,
  onGenerateRewrite
}: CandidateGroupsProps) {
  return (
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
            group="decode"
            index={index}
            onPick={onPick}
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
              <span className="kbd">↵</span>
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
            改写会发送首选候选至模型服务
            <button className="gen-btn" onClick={onGenerateRewrite} type="button">
              <span className="kbd">⌘</span>
              <span className="kbd">↵</span>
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
              group="rewrite"
              index={index}
              onPick={onPick}
            />
          ))
        )}
      </div>
    </div>
  );
});

const PanelHints = memo(function PanelHints() {
  return (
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
  );
});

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

      <CandidateGroups
        decode={decode}
        rewrite={rewrite}
        rewriteState={rewriteState}
        activeGroup={activeGroup}
        selectedIndex={selectedIndex}
        onPick={onPick}
        onGenerateRewrite={onGenerateRewrite}
      />

      <PanelHints />
    </div>
  );
}
