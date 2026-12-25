"use client";

import { useEffect, useMemo, useState } from "react";

const fallbackOrigin = "https://nerva-input.pages.dev";

export function InstallCommand() {
  const [origin, setOrigin] = useState(fallbackOrigin);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (window.location.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  const command = useMemo(() => `curl -fsSL ${origin}/install.sh | bash`, [origin]);

  const copyCommand = async () => {
    await navigator.clipboard.writeText(command);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-md border border-white/10 bg-black/30 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-white/45">Terminal install</div>
          <div className="mt-1 text-sm text-white/60">一行命令下载最新 GitHub Release 并安装。</div>
        </div>
        <button
          className="rounded-md border border-white/10 px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10"
          onClick={() => void copyCommand()}
          type="button"
        >
          {copied ? "已复制" : "复制"}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-md border border-white/10 bg-[#08080a] p-4 font-mono text-sm leading-6 text-emerald-100">
        <code>{command}</code>
      </pre>
    </div>
  );
}
