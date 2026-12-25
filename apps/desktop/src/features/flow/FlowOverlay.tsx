import type {
  FlowCandidate,
  FlowEdge,
  FlowGroup,
  FlowPhase,
  RawSegment,
  RewriteState
} from "./types";
import { CandidatePanel } from "./CandidatePanel";
import { FlowBar } from "./FlowBar";

type FlowOverlayProps = {
  phase: FlowPhase;
  edge: FlowEdge;
  raw: string;
  beat: boolean;
  rawSegments: RawSegment[];
  engine: string;
  decode: FlowCandidate[];
  rewrite: FlowCandidate[];
  rewriteState: RewriteState;
  activeGroup: FlowGroup;
  selectedIndex: number;
  notice?: string | null;
  onPick: (group: FlowGroup, index: number) => void;
  onGenerateRewrite: () => void;
};

export function FlowOverlay(props: FlowOverlayProps) {
  if (props.phase === "hidden") {
    return null;
  }

  const shouldShowPanel = props.phase === "panel" && props.raw.trim().length > 0;

  return (
    <div className="flow-layer">
      <div className={`flow-anchor edge-${props.edge}`}>
        {shouldShowPanel ? (
          <CandidatePanel
            raw={props.raw}
            rawSegments={props.rawSegments}
            engine={props.engine}
            decode={props.decode}
            rewrite={props.rewrite}
            rewriteState={props.rewriteState}
            activeGroup={props.activeGroup}
            selectedIndex={props.selectedIndex}
            onPick={props.onPick}
            onGenerateRewrite={props.onGenerateRewrite}
          />
        ) : (
          <FlowBar phase={props.phase} raw={props.raw} beat={props.beat} notice={props.notice} />
        )}
      </div>
    </div>
  );
}
