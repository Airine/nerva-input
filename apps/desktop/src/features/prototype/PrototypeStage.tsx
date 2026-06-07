"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlowOverlay } from "@/features/flow/FlowOverlay";
import { decodeRawInput, rewriteText } from "@/features/flow/engineClient";
import {
  mockDecodeCandidates,
  mockRewriteCandidates,
  sampleRawInput,
  sampleRawSegments
} from "@/features/flow/mockData";
import { renderMixed } from "@/features/flow/renderMixed";
import type {
  FlowCandidate,
  FlowEdge,
  FlowGroup,
  FlowPhase,
  RewriteState
} from "@/features/flow/types";

const maxCandidates = 5;

function candidateText(candidate: FlowCandidate | undefined) {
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

export function PrototypeStage({ initialEdge = "bottom" }: { initialEdge?: FlowEdge }) {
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
  const [draft, setDraft] = useState("");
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

  const cancel = useCallback(() => {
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
      setDraft(text);
      cancel();
    },
    [cancel, decodeCandidates, rewriteCandidates]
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

  return (
    <main className="bi-root" data-theme="dark" data-density="regular">
      <div className="desktop">
        <div className="menubar">
          <span className="mb-title">Chat</span>
          <span className="mb-item">文件</span>
          <span className="mb-item">编辑</span>
          <span className="mb-item">显示</span>
          <span className="mb-item">对话</span>
          <span className="mb-right">
            <span className="mb-status on">
              <span className="mb-glyph">B</span>
              <span className="mb-dot" />
            </span>
            <span className="mb-clock">周六 16:30</span>
          </span>
        </div>

        <section className="prototype-chat win">
          <div className="titlebar">
            <div className="traffic">
              <span className="tl r" />
              <span className="tl y" />
              <span className="tl g" />
            </div>
            <span className="tb-title">林一帆</span>
          </div>
          <div className="proto-chat-body">
            <aside className="proto-sidebar">
              <div className="proto-search">搜索</div>
              {["林一帆", "评测小组", "赵岭", "Ops"].map((name, index) => (
                <div className={`proto-contact${index === 0 ? " active" : ""}`} key={name}>
                  <span className="proto-avatar">{name[0]}</span>
                  <span>
                    <b>{name}</b>
                    <small>{index === 0 ? "好，主要看跟 baseline 的差距" : "周报已更新"}</small>
                  </span>
                </div>
              ))}
            </aside>
            <div className="proto-thread">
              <div className="proto-head">
                <span className="proto-avatar">林</span>
                <span>
                  <b>林一帆</b>
                  <small>在线</small>
                </span>
              </div>
              <div className="proto-messages">
                <span className="msg in">实验跑完了吗？昨天那版分词改动</span>
                <span className="msg out">跑完了，我把对比贴一下</span>
                <span className="msg in">好，主要看跟 baseline 的差距</span>
              </div>
              <div className="proto-composer">
                <div className="proto-field">
                  {draft ? (
                    <span className="draft">{renderMixed(draft, "draft")}</span>
                  ) : (
                    <span className="ph">输入消息…</span>
                  )}
                  <span className="typed-cursor" />
                </div>
                <button className={`send${draft ? " ready" : ""}`} type="button">
                  ↑
                </button>
              </div>
            </div>
          </div>
        </section>

        <div className="prototype-dock">
          <span>原型</span>
          <button type="button" onClick={() => setPhase("armed")}>
            Flow Input
          </button>
          <button type="button" onClick={() => setEdge((value) => (value === "bottom" ? "top" : "bottom"))}>
            {edge === "bottom" ? "底部" : "顶部"}
          </button>
          <button
            type="button"
            onClick={() => {
              setRaw(sampleRawInput);
              setDecodeCandidates(mockDecodeCandidates);
              setRewriteCandidates(mockRewriteCandidates);
              setEngineLabel("DeepSeek V4 Flash");
              setPhase("panel");
              setRewriteState("ready");
            }}
          >
            重播
          </button>
        </div>

        <FlowOverlay
          phase={phase}
          edge={edge}
          raw={raw}
          beat={beat}
          rawSegments={rawSegments}
          engine={engineLabel}
          decode={decodeCandidates}
          rewrite={rewriteCandidates}
          rewriteState={rewriteState}
          activeGroup={activeGroup}
          selectedIndex={selectedIndex}
          onPick={commit}
          onGenerateRewrite={generateRewrite}
        />
      </div>
    </main>
  );
}
