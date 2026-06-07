"use client";

import { useState } from "react";
import { FlowOverlay } from "@/features/flow/FlowOverlay";
import {
  mockDecodeCandidates,
  mockRewriteCandidates,
  sampleRawInput
} from "@/features/flow/mockData";
import { renderMixed } from "@/features/flow/renderMixed";
import type { FlowEdge } from "@/features/flow/types";
import { useFlowSession } from "@/features/flow/useFlowSession";

export function PrototypeStage({ initialEdge = "bottom" }: { initialEdge?: FlowEdge }) {
  const [draft, setDraft] = useState("");
  const flow = useFlowSession({
    initialEdge,
    onCommitText: setDraft,
    useDemoContent: true
  });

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
          <button type="button" onClick={() => flow.setPhase("armed")}>
            Flow Input
          </button>
          <button
            type="button"
            onClick={() => flow.setEdge((value) => (value === "bottom" ? "top" : "bottom"))}
          >
            {flow.edge === "bottom" ? "底部" : "顶部"}
          </button>
          <button
            type="button"
            onClick={() => {
              flow.setRaw(sampleRawInput);
              flow.setDecodeCandidates(mockDecodeCandidates);
              flow.setRewriteCandidates(mockRewriteCandidates);
              flow.setEngineLabel("DeepSeek V4 Flash");
              flow.setPhase("panel");
              flow.setRewriteState("ready");
            }}
          >
            重播
          </button>
        </div>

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
      </div>
    </main>
  );
}
