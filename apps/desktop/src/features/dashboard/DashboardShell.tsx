import Link from "next/link";

type DashboardView = "overview" | "settings" | "dictionary" | "activity";

type DashboardShellProps = {
  active: DashboardView;
};

const navItems: Array<{ id: DashboardView; href: string; label: string; mark: string }> = [
  { id: "overview", href: "/", label: "Dashboard", mark: "D" },
  { id: "settings", href: "/settings", label: "设置", mark: "S" },
  { id: "dictionary", href: "/dictionary", label: "词典管理", mark: "L" },
  { id: "activity", href: "/activity", label: "活动记录", mark: "A" }
];

function ShellPanel({
  title,
  action,
  children
}: {
  title: string;
  action?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-md border border-white/10 bg-white/[0.045] p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-white/90">{title}</h2>
        {action ? (
          <button className="rounded-md border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10" type="button">
            {action}
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function StatusPill({ text, tone = "neutral" }: { text: string; tone?: "good" | "neutral" }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-1 text-xs ${
        tone === "good"
          ? "bg-emerald-400/12 text-emerald-200"
          : "bg-white/[0.08] text-white/60"
      }`}
    >
      {text}
    </span>
  );
}

function OverviewView() {
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 md:grid-cols-4">
        {[
          ["Flow sessions", "128", "本周"],
          ["Rewrite latency", "1.3s", "DeepSeek V4 Flash"],
          ["Baseline", "Rime", "已连接"],
          ["Protected words", "24", "词典"]
        ].map(([label, value, meta]) => (
          <div className="rounded-md border border-white/10 bg-white/[0.045] p-4" key={label}>
            <div className="text-xs uppercase tracking-[0.16em] text-white/[0.35]">{label}</div>
            <div className="mt-3 text-2xl font-semibold tracking-normal text-white">{value}</div>
            <div className="mt-1 text-xs text-white/[0.45]">{meta}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
        <ShellPanel title="输入链路">
          <div className="grid gap-3">
            {[
              ["Option+Space", "打开 Flow 浮窗", "active"],
              ["Rime baseline", "拼音候选和词频基线", "active"],
              ["Local rewrite", "输入暂停后自动生成 Rewrite", "active"],
              ["Commit bridge", "写回前台输入框", "stub"]
            ].map(([label, desc, state]) => (
              <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-3 last:border-0 last:pb-0" key={label}>
                <div>
                  <div className="text-sm font-medium text-white/[0.85]">{label}</div>
                  <div className="mt-1 text-sm text-white/[0.45]">{desc}</div>
                </div>
                <StatusPill text={state === "active" ? "运行中" : "待接入"} tone={state === "active" ? "good" : "neutral"} />
              </div>
            ))}
          </div>
        </ShellPanel>

        <ShellPanel title="快捷入口">
          <div className="grid gap-3">
            <Link className="rounded-md border border-white/10 px-4 py-3 text-sm text-white/75 hover:bg-white/10" href="/settings">
              调整快捷键和模型
            </Link>
            <Link className="rounded-md border border-white/10 px-4 py-3 text-sm text-white/75 hover:bg-white/10" href="/dictionary">
              管理专有词和保护词
            </Link>
            <Link className="rounded-md border border-white/10 px-4 py-3 text-sm text-white/75 hover:bg-white/10" href="/dev/prototype">
              打开设计原型
            </Link>
          </div>
        </ShellPanel>
      </div>
    </div>
  );
}

function SettingsView() {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <ShellPanel title="快捷键">
        <div className="grid gap-3">
          {[
            ["呼出 Flow", "Option + Space"],
            ["提交 Decode", "Enter"],
            ["生成/提交 Rewrite", "Command + Enter"],
            ["切换候选组", "Tab"]
          ].map(([label, value]) => (
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 last:border-0 last:pb-0" key={label}>
              <span className="text-sm text-white/70">{label}</span>
              <kbd className="rounded-md border border-white/[0.12] bg-white/[0.08] px-2 py-1 text-xs text-white/70">{value}</kbd>
            </div>
          ))}
        </div>
      </ShellPanel>

      <ShellPanel title="模型和基线">
        <div className="grid gap-3 text-sm">
          <div className="flex items-center justify-between"><span className="text-white/[0.55]">Pinyin baseline</span><StatusPill text="Rime" tone="good" /></div>
          <div className="flex items-center justify-between"><span className="text-white/[0.55]">Rewrite model</span><StatusPill text="DeepSeek V4 Flash" tone="good" /></div>
          <div className="flex items-center justify-between"><span className="text-white/[0.55]">Auto rewrite</span><StatusPill text="开启" tone="good" /></div>
          <div className="flex items-center justify-between"><span className="text-white/[0.55]">Engine endpoint</span><span className="font-mono text-xs text-white/[0.45]">127.0.0.1:8766</span></div>
        </div>
      </ShellPanel>
    </div>
  );
}

function DictionaryView() {
  const terms = ["baseline", "Rime", "DeepSeek", "Typeless", "code review", "Flow"];
  return (
    <div className="grid gap-5">
      <ShellPanel title="保护词" action="添加">
        <div className="flex flex-wrap gap-2">
          {terms.map((term) => (
            <span className="rounded-md border border-white/10 bg-white/[0.08] px-3 py-2 text-sm text-white/75" key={term}>{term}</span>
          ))}
        </div>
      </ShellPanel>
      <ShellPanel title="匹配规则">
        <div className="grid gap-3 text-sm text-white/60">
          <div className="rounded-md border border-white/[0.08] p-3">英文 token 默认保护，不参与中文改写。</div>
          <div className="rounded-md border border-white/[0.08] p-3">空格作为中英文切分边界，标点附近建议保留空格。</div>
          <div className="rounded-md border border-white/[0.08] p-3">Rewrite 只改写首选 Decode 结果，不回写原始字母。</div>
        </div>
      </ShellPanel>
    </div>
  );
}

function ActivityView() {
  return (
    <ShellPanel title="最近活动">
      <div className="grid gap-3">
        {[
          ["Flow overlay", "候选浮窗已启动", "刚刚"],
          ["Rewrite", "自动 rewrite 已启用", "刚刚"],
          ["Rime", "baseline health ok", "1 分钟前"],
          ["Electron", "Cmd+R reload 已拦截", "1 分钟前"]
        ].map(([label, desc, time]) => (
          <div className="grid grid-cols-[130px_1fr_90px] gap-3 border-b border-white/[0.08] pb-3 text-sm last:border-0 last:pb-0" key={label}>
            <span className="font-medium text-white/80">{label}</span>
            <span className="text-white/[0.55]">{desc}</span>
            <span className="text-right text-white/[0.35]">{time}</span>
          </div>
        ))}
      </div>
    </ShellPanel>
  );
}

export function DashboardShell({ active }: DashboardShellProps) {
  const title =
    active === "overview"
      ? "Dashboard"
      : active === "settings"
        ? "设置"
        : active === "dictionary"
          ? "词典管理"
          : "活动记录";

  return (
    <main className="min-h-screen bg-[#101014] text-white">
      <div className="grid min-h-screen grid-cols-[220px_1fr]">
        <aside className="border-r border-white/10 bg-white/[0.035] p-4">
          <div className="mb-8">
            <div className="text-lg font-semibold tracking-normal">Best Input</div>
            <div className="mt-1 text-xs text-white/40">Flow desktop companion</div>
          </div>
          <nav className="grid gap-1">
            {navItems.map((item) => (
              <Link
                className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm ${
                  item.id === active ? "bg-white text-black" : "text-white/60 hover:bg-white/[0.08] hover:text-white"
                }`}
                href={item.href}
                key={item.id}
              >
                <span className={`grid h-6 w-6 place-items-center rounded-md text-xs ${item.id === active ? "bg-black/10" : "bg-white/[0.08]"}`}>
                  {item.mark}
                </span>
                {item.label}
              </Link>
            ))}
          </nav>
        </aside>

        <section className="overflow-auto p-8">
          <header className="mb-7 flex items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-normal">{title}</h1>
              <p className="mt-1 text-sm text-white/[0.45]">管理输入体验、模型、词典和本地服务状态。</p>
            </div>
            <StatusPill text="Engine online" tone="good" />
          </header>
          {active === "overview" ? <OverviewView /> : null}
          {active === "settings" ? <SettingsView /> : null}
          {active === "dictionary" ? <DictionaryView /> : null}
          {active === "activity" ? <ActivityView /> : null}
        </section>
      </div>
    </main>
  );
}
