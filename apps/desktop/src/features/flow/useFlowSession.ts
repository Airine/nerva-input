"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { decodeRawInput, rewriteText } from "./engineClient";
import {
  mockDecodeCandidates,
  mockRewriteCandidates,
  sampleRawInput,
  sampleRawSegments
} from "./mockData";
import type {
  FlowCandidate,
  FlowEdge,
  FlowGroup,
  FlowPhase,
  RewriteState
} from "./types";

const maxCandidates = 5;

type FlowSessionOptions = {
  initialEdge?: FlowEdge;
  onCommitText?: (text: string) => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
};

export function candidateText(candidate: FlowCandidate | undefined) {
  if (!candidate) {
    return "";
  }
  return candidate.struct ? candidate.struct.join("；") : candidate.text;
}

function segmentRaw(raw: string) {
  if (raw === sampleRawInput) {
    return sampleRawSegments;
  }

  return raw
    .split(/\s+/)
    .filter(Boolean)
    .map((value) => ({
      value,
      kind: /^[A-Za-z][A-Za-z0-9._-]*$/.test(value) && value.length <= 12 ? "en" : "py"
    })) as typeof sampleRawSegments;
}

export function useFlowSession({
  initialEdge = "bottom",
  onCommitText,
  onCancel
}: FlowSessionOptions = {}) {
  const [phase, setPhase] = useState<FlowPhase>("armed");
  const [edge, setEdge] = useState<FlowEdge>(initialEdge);
  const [raw, setRaw] = useState("");
  const [beat, setBeat] = useState(false);
  const [activeGroup, setActiveGroup] = useState<FlowGroup>("decode");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [rewriteState, setRewriteState] = useState<RewriteState>("idle");
  const [decodeCandidates, setDecodeCandidates] =
    useState<FlowCandidate[]>(mockDecodeCandidates);
  const [rewriteCandidates, setRewriteCandidates] =
    useState<FlowCandidate[]>(mockRewriteCandidates);
  const [engineLabel, setEngineLabel] = useState("本地服务");
  const panelTimer = useRef<number | null>(null);
  const rewriteTimer = useRef<number | null>(null);
  const beatTimer = useRef<number | null>(null);
  const decodeRequestId = useRef(0);

  const rawSegments = useMemo(() => segmentRaw(raw), [raw]);

  const clearTimer = (timer: React.MutableRefObject<number | null>) => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const resetSession = useCallback(() => {
    clearTimer(panelTimer);
    clearTimer(rewriteTimer);
    clearTimer(beatTimer);
    setPhase("armed");
    setRaw("");
    setActiveGroup("decode");
    setSelectedIndex(0);
    setRewriteState("idle");
    setDecodeCandidates(mockDecodeCandidates);
    setRewriteCandidates(mockRewriteCandidates);
  }, []);

  const cancel = useCallback(() => {
    resetSession();
    void onCancel?.();
  }, [onCancel, resetSession]);

  const showPanelSoon = useCallback(() => {
    clearTimer(panelTimer);
    panelTimer.current = window.setTimeout(() => {
      setPhase("panel");
      setRewriteState("idle");
    }, 320);
  }, []);

  const appendText = useCallback(
    (text: string) => {
      setPhase((value) => (value === "panel" ? "panel" : "typing"));
      setRaw((value) => `${value}${text}`);
      setBeat(true);
      clearTimer(beatTimer);
      beatTimer.current = window.setTimeout(() => setBeat(false), 140);
      showPanelSoon();
    },
    [showPanelSoon]
  );

  const commit = useCallback(
    (group: FlowGroup, index: number) => {
      const source = group === "rewrite" ? rewriteCandidates : decodeCandidates;
      const text = candidateText(source[index]);
      if (!text) {
        return;
      }
      void Promise.resolve(onCommitText?.(text)).finally(resetSession);
    },
    [decodeCandidates, onCommitText, resetSession, rewriteCandidates]
  );

  const generateRewrite = useCallback(async () => {
    const sourceText = candidateText(decodeCandidates[0]);
    if (!sourceText) {
      return;
    }

    setRewriteState("loading");
    clearTimer(rewriteTimer);
    const result = await rewriteText(sourceText);
    setRewriteCandidates(result.candidates);
    setEngineLabel(result.offline ? "离线 Mock" : "Rewrite");
    setRewriteState("ready");
    setActiveGroup("rewrite");
    setSelectedIndex(0);
  }, [decodeCandidates]);

  useEffect(() => {
    if (!raw.trim()) {
      decodeRequestId.current += 1;
      setDecodeCandidates(mockDecodeCandidates);
      setRewriteCandidates(mockRewriteCandidates);
      setEngineLabel("本地服务");
      return;
    }

    const requestId = decodeRequestId.current + 1;
    decodeRequestId.current = requestId;
    const timer = window.setTimeout(async () => {
      const result = await decodeRawInput(raw);
      if (decodeRequestId.current !== requestId) {
        return;
      }
      setDecodeCandidates(result.candidates);
      setEngineLabel(result.offline ? "离线 Mock" : result.engine);
      setRewriteState("idle");
      setActiveGroup("decode");
      setSelectedIndex(0);
    }, 180);

    return () => window.clearTimeout(timer);
  }, [raw]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const optionSpace = event.altKey && (event.code === "Space" || event.key === " ");
      if (optionSpace) {
        event.preventDefault();
        if (phase === "hidden") {
          setPhase("armed");
        } else {
          cancel();
          setPhase("hidden");
        }
        return;
      }

      if (phase === "hidden") {
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        cancel();
        return;
      }

      if (event.key === "F2") {
        event.preventDefault();
        setEdge((value) => (value === "bottom" ? "top" : "bottom"));
        return;
      }

      if (event.key === "Backspace") {
        event.preventDefault();
        setRaw((value) => value.slice(0, -1));
        showPanelSoon();
        return;
      }

      if (event.key === "Tab") {
        event.preventDefault();
        setActiveGroup((value) => (value === "decode" ? "rewrite" : "decode"));
        setSelectedIndex(0);
        return;
      }

      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        if (rewriteState === "ready") {
          commit("rewrite", 0);
        } else {
          generateRewrite();
        }
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        commit("decode", 0);
        return;
      }

      if (/^[1-5]$/.test(event.key)) {
        event.preventDefault();
        const index = Number(event.key) - 1;
        commit(activeGroup, index);
        return;
      }

      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSelectedIndex((value) => Math.min(maxCandidates - 1, value + 1));
        return;
      }

      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSelectedIndex((value) => Math.max(0, value - 1));
        return;
      }

      if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        appendText(event.key);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeGroup,
    appendText,
    cancel,
    commit,
    generateRewrite,
    phase,
    rewriteState,
    showPanelSoon
  ]);

  useEffect(() => {
    return () => {
      clearTimer(panelTimer);
      clearTimer(rewriteTimer);
      clearTimer(beatTimer);
    };
  }, []);

  return {
    activeGroup,
    beat,
    commit,
    decodeCandidates,
    edge,
    engineLabel,
    generateRewrite,
    phase,
    raw,
    rawSegments,
    rewriteCandidates,
    rewriteState,
    selectedIndex,
    setDecodeCandidates,
    setEdge,
    setEngineLabel,
    setPhase,
    setRaw,
    setRewriteCandidates,
    setRewriteState
  };
}
