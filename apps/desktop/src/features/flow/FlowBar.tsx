import type { FlowPhase } from "./types";
import { ComposeGlyph } from "./ComposeGlyph";

type FlowBarProps = {
  phase: FlowPhase;
  raw: string;
  beat: boolean;
  notice?: string | null;
};

export function FlowBar({ phase, raw, beat, notice }: FlowBarProps) {
  const armed = phase === "armed";
  const compactRaw = raw.replace(/\s/g, "");

  return (
    <div className={`flow-surface flow-bar${armed ? " armed" : ""}`}>
      <ComposeGlyph />
      {armed ? (
        <span className={`bar-label${notice ? " warning" : ""}`}>
          {notice ?? "Flow Input · 开始输入"}
        </span>
      ) : (
        <span className="bar-preview">
          <span className="seg">{raw.replace(/ /g, "\u2002")}</span>
          <span className="bar-caret" />
        </span>
      )}
      <span className="bar-count">
        {!armed && <span className={`ks-pulse${beat ? " beat" : ""}`} />}
        {!armed && <span className="bar-len">{compactRaw.length}</span>}
        {armed && <span className="bar-esc">esc</span>}
      </span>
    </div>
  );
}
