"use client";

import { useCallback, useEffect } from "react";
import { FlowOverlay } from "./FlowOverlay";
import { useFlowSession } from "./useFlowSession";

declare global {
  interface Window {
    bestInput?: {
      commitText(text: string): Promise<{ ok: boolean }>;
      cancelFlow(): Promise<{ ok: boolean }>;
      getFocusPlacement(): Promise<{ edge: "top" | "bottom" }>;
    };
  }
}

export function ElectronFlowOverlayStage() {
  const commitText = useCallback(async (text: string) => {
    await window.bestInput?.commitText(text);
  }, []);

  const cancelFlow = useCallback(async () => {
    await window.bestInput?.cancelFlow();
  }, []);

  const flow = useFlowSession({
    initialEdge: "bottom",
    onCommitText: commitText,
    onCancel: cancelFlow
  });
  const setFlowEdge = flow.setEdge;

  useEffect(() => {
    let active = true;
    void window.bestInput
      ?.getFocusPlacement()
      .then(({ edge }) => {
        if (active) {
          setFlowEdge(edge);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [setFlowEdge]);

  return (
    <main className="bi-root overlay-root" data-theme="dark" data-density="regular">
      <FlowOverlay
        phase={flow.phase}
        edge={flow.edge}
        raw={flow.raw}
        beat={flow.beat}
        rawSegments={flow.rawSegments}
        engine={flow.engineLabel}
        decode={flow.decodeCandidates}
        rewrite={flow.rewriteCandidates}
        rewriteState={flow.rewriteState}
        activeGroup={flow.activeGroup}
        selectedIndex={flow.selectedIndex}
        onPick={flow.commit}
        onGenerateRewrite={flow.generateRewrite}
      />
    </main>
  );
}
