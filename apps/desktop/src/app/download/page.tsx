import Link from "next/link";
import { InstallCommand } from "@/features/download/InstallCommand";

const manualCommands = `# 仅对你信任来源的 Nerva Input alpha build 使用。
xattr -dr com.apple.quarantine "$HOME/Downloads/Nerva Input-0.1.0-arm64.dmg"
open "$HOME/Downloads/Nerva Input-0.1.0-arm64.dmg"

# 把 Nerva Input.app 拖到 /Applications 后：
xattr -dr com.apple.quarantine "/Applications/Nerva Input.app"
codesign --force --deep --sign - "/Applications/Nerva Input.app"
open "/Applications/Nerva Input.app"`;

export default function DownloadPage() {
  return (
    <main className="min-h-screen overflow-y-auto bg-[#111116] text-white">
      <section className="mx-auto grid min-h-screen max-w-6xl content-center gap-10 px-6 py-14 lg:grid-cols-[0.95fr_1.05fr] lg:px-10">
        <div className="flex flex-col justify-center">
          <Link className="mb-12 text-sm text-white/50 hover:text-white" href="/">
            Nerva Input
          </Link>
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-200/70">Alpha distribution</p>
          <h1 className="max-w-xl text-5xl font-semibold leading-[1.04] tracking-normal text-white md:text-6xl">
            下载 Nerva Input
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-white/62">
            当前版本通过 GitHub Releases 分发 DMG。正式 Developer ID 和 notarization 完成前，
            这里提供临时安装未公证构建的命令行流程。
          </p>
          <div className="mt-8 grid gap-3 text-sm text-white/55">
            <div className="rounded-md border border-white/10 bg-white/[0.045] p-4">
              <div className="font-medium text-white/82">下载源</div>
              <div className="mt-1">GitHub Releases 承载 DMG，页面和 install.sh 可以部署到 Cloudflare Pages。</div>
            </div>
            <div className="rounded-md border border-amber-300/20 bg-amber-300/10 p-4 text-amber-50/78">
              这不是正式签名版本。只对你信任的 alpha 构建使用；正式版本发布后将不再需要本地签名步骤。
            </div>
          </div>
        </div>

        <div className="grid content-center gap-5">
          <InstallCommand />

          <div className="rounded-md border border-white/10 bg-white/[0.045] p-5">
            <div className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-white/45">Manual fallback</div>
            <p className="mb-4 text-sm leading-6 text-white/55">
              如果你已经手动下载了 DMG，可以用下面的备用命令处理 quarantine 和临时本地签名。
            </p>
            <pre className="overflow-x-auto rounded-md border border-white/10 bg-[#08080a] p-4 font-mono text-xs leading-5 text-white/74">
              <code>{manualCommands}</code>
            </pre>
          </div>
        </div>
      </section>
    </main>
  );
}
