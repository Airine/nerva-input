"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { decodeRawInput, rewriteText } from "./engineClient";
import { defaultAutoRewriteDelayMs } from "./settings";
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
const emptyCandidates: FlowCandidate[] = [];

type FlowSessionOptions = {
  autoRewrite?: boolean;
  autoRewriteDelayMs?: number;
  initialEdge?: FlowEdge;
  onCommitText?: (text: string) => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
  useDemoContent?: boolean;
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
  autoRewrite = true,
  autoRewriteDelayMs = defaultAutoRewriteDelayMs,
  initialEdge = "bottom",
  onCommitText,
  onCancel,
  useDemoContent = false
}: FlowSessionOptions = {}) {
  const initialDecodeCandidates = useDemoContent ? mockDecodeCandidates : emptyCandidates;
  const initialRewriteCandidates = useDemoContent ? mockRewriteCandidates : emptyCandidates;
  const offlineEngineLabel = useDemoContent ? "离线 Mock" : "离线";
  const [phase, setPhase] = useState<FlowPhase>("armed");
  const [edge, setEdge] = useState<FlowEdge>(initialEdge);
  const [raw, setRawState] = useState("");
  const [beat, setBeat] = useState(false);
  const [activeGroup, setActiveGroup] = useState<FlowGroup>("decode");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [rewriteState, setRewriteState] = useState<RewriteState>("idle");
  const [decodeCandidates, setDecodeCandidates] =
    useState<FlowCandidate[]>(initialDecodeCandidates);
  const [rewriteCandidates, setRewriteCandidates] =
    useState<FlowCandidate[]>(initialRewriteCandidates);
  const [engineLabel, setEngineLabel] = useState("本地服务");
  const panelTimer = useRef<number | null>(null);
  const rewriteTimer = useRef<number | null>(null);
  const autoRewriteTimer = useRef<number | null>(null);
  const beatTimer = useRef<number | null>(null);
  const decodeRequestId = useRef(0);
  const rewriteRequestId = useRef(0);
  const commitInFlight = useRef(false);
  const rewrittenSourceRef = useRef("");
  const rawRef = useRef("");

  const rawSegments = useMemo(() => segmentRaw(raw), [raw]);

  const setRaw = useCallback((value: string | ((current: string) => string)) => {
    setRawState((current) => {
      const next = typeof value === "function" ? value(current) : value;
      rawRef.current = next;
      return next;
    });
  }, []);

  const clearTimer = (timer: React.MutableRefObject<number | null>) => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const resetSession = useCallback(() => {
    clearTimer(panelTimer);
    clearTimer(rewriteTimer);
    clearTimer(autoRewriteTimer);
    clearTimer(beatTimer);
    decodeRequestId.current += 1;
    rewriteRequestId.current += 1;
    commitInFlight.current = false;
    rewrittenSourceRef.current = "";
    setPhase("armed");
    setRaw("");
    setActiveGroup("decode");
    setSelectedIndex(0);
    setRewriteState("idle");
    setDecodeCandidates(initialDecodeCandidates);
    setRewriteCandidates(initialRewriteCandidates);
  }, [initialDecodeCandidates, initialRewriteCandidates, setRaw]);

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
      const nextRaw = `${rawRef.current}${text}`;
      setRaw(nextRaw);
      if (!nextRaw.trim()) {
        setPhase("armed");
        return;
      }
      setPhase((value) => (value === "panel" ? "panel" : "typing"));
      setBeat(true);
      clearTimer(beatTimer);
      beatTimer.current = window.setTimeout(() => setBeat(false), 140);
      showPanelSoon();
    },
    [setRaw, showPanelSoon]
  );

  const resolveDecodeCandidateForCommit = useCallback(async (index: number) => {
    const source = decodeCandidates[index] ?? decodeCandidates[0];
    if (source) {
      return source;
    }

    const rawInput = rawRef.current.trim();
    if (!rawInput) {
      return undefined;
    }

    const result = await decodeRawInput(rawInput, {
      fallbackCandidates: initialDecodeCandidates,
      fallbackEngine: offlineEngineLabel
    });
    setDecodeCandidates(result.candidates);
    setEngineLabel(result.offline ? offlineEngineLabel : result.engine);
    return result.candidates[index] ?? result.candidates[0];
  }, [decodeCandidates, initialDecodeCandidates, offlineEngineLabel]);

  const commit = useCallback(
    (group: FlowGroup, index: number) => {
      if (!rawRef.current.trim() || commitInFlight.current) {
        return;
      }

      commitInFlight.current = true;
      void (async () => {
        try {
          const candidate =
            group === "rewrite"
              ? rewriteCandidates[index] ?? rewriteCandidates[0]
              : await resolveDecodeCandidateForCommit(index);
          const text = candidateText(candidate);
          if (!text) {
            return;
          }

          await Promise.resolve(onCommitText?.(text));
        } catch (error) {
          console.error("[Nerva Input] commit failed:", error);
        } finally {
          commitInFlight.current = false;
          resetSession();
        }
      })();
    },
    [onCommitText, resetSession, resolveDecodeCandidateForCommit, rewriteCandidates]
  );

  const runRewrite = useCallback(async (
    sourceText: string,
    options: { activateGroup: boolean }
  ) => {
    if (!sourceText) {
      return;
    }

    const requestId = rewriteRequestId.current + 1;
    rewriteRequestId.current = requestId;
    setRewriteState("loading");
    clearTimer(rewriteTimer);
    const result = await rewriteText(sourceText, {
      fallbackCandidates: initialRewriteCandidates,
      fallbackEngine: offlineEngineLabel
    });
    if (rewriteRequestId.current !== requestId) {
      return;
    }
    rewrittenSourceRef.current = sourceText;
    setRewriteCandidates(result.candidates);
    setEngineLabel(result.offline ? offlineEngineLabel : "Rewrite");
    setRewriteState("ready");
    if (options.activateGroup) {
      setActiveGroup("rewrite");
      setSelectedIndex(0);
    }
  }, [initialRewriteCandidates, offlineEngineLabel]);

  const generateRewrite = useCallback(async () => {
    if (!rawRef.current.trim() || rewriteState === "loading") {
      return;
    }
    const sourceText = candidateText(decodeCandidates[0]);
    await runRewrite(sourceText, { activateGroup: true });
  }, [decodeCandidates, rewriteState, runRewrite]);

  useEffect(() => {
    if (!raw.trim()) {
      decodeRequestId.current += 1;
      rewriteRequestId.current += 1;
      rewrittenSourceRef.current = "";
      clearTimer(autoRewriteTimer);
      setDecodeCandidates(initialDecodeCandidates);
      setRewriteCandidates(initialRewriteCandidates);
      setEngineLabel("本地服务");
      return;
    }

    const requestId = decodeRequestId.current + 1;
    decodeRequestId.current = requestId;
    const timer = window.setTimeout(async () => {
      const result = await decodeRawInput(raw, {
        fallbackCandidates: initialDecodeCandidates,
        fallbackEngine: offlineEngineLabel
      });
      if (decodeRequestId.current !== requestId) {
        return;
      }
      setDecodeCandidates(result.candidates);
      setEngineLabel(result.offline ? offlineEngineLabel : result.engine);
      setRewriteState("idle");
      setRewriteCandidates(initialRewriteCandidates);
      setActiveGroup("decode");
      setSelectedIndex(0);
    }, 180);

    return () => window.clearTimeout(timer);
  }, [initialDecodeCandidates, initialRewriteCandidates, offlineEngineLabel, raw]);

  useEffect(() => {
    clearTimer(autoRewriteTimer);
    if (!autoRewrite || !raw.trim() || decodeCandidates.length === 0) {
      return;
    }

    const sourceText = candidateText(decodeCandidates[0]);
    if (!sourceText || sourceText === rewrittenSourceRef.current) {
      return;
    }

    autoRewriteTimer.current = window.setTimeout(() => {
      void runRewrite(sourceText, { activateGroup: false });
    }, autoRewriteDelayMs);

    return () => clearTimer(autoRewriteTimer);
  }, [autoRewrite, autoRewriteDelayMs, decodeCandidates, raw, runRewrite]);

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
        const nextRaw = rawRef.current.slice(0, -1);
        setRaw(nextRaw);
        if (nextRaw.trim()) {
          showPanelSoon();
        } else {
          clearTimer(panelTimer);
          setPhase("armed");
        }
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
        commit(activeGroup, selectedIndex);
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
    selectedIndex,
    setRaw,
    showPanelSoon
  ]);

  useEffect(() => {
    return () => {
      clearTimer(panelTimer);
      clearTimer(rewriteTimer);
      clearTimer(autoRewriteTimer);
      clearTimer(beatTimer);
      rewriteRequestId.current += 1;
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
    resetSession,
    setDecodeCandidates,
    setEdge,
    setEngineLabel,
    setPhase,
    setRaw,
    setRewriteCandidates,
    setRewriteState
  };
}
