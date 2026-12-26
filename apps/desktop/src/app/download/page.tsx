import Link from "next/link";
import { InstallCommand } from "@/features/download/InstallCommand";

export default function DownloadPage() {
  return (
    <main className="min-h-screen overflow-y-auto bg-[#111116] text-white">
      <section className="mx-auto grid min-h-screen max-w-6xl content-center gap-10 px-6 py-14 lg:grid-cols-2 lg:px-10">
        <div>
          <Link className="text-sm text-white/60 hover:text-white" href="/">Nerva Input</Link>
          <p className="mt-12 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-200">
            macOS 26+ · Apple Silicon
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-normal md:text-5xl">下载 Nerva Input 桌面版</h1>
          <p className="mt-6 text-lg leading-8 text-white/70">
            选择文件名以 Nerva-Input-Desktop 开头、已获 Developer ID 签名和 Apple 公证的版本。
            桌面版通过快捷键打开 Flow Bar，需要有效许可证。
          </p>
          <a
            className="mt-8 inline-block rounded-md bg-emerald-200 px-5 py-3 font-medium text-[#101914]"
            href="https://github.com/Airine/nerva-input/releases"
          >
            查看 GitHub Releases
          </a>
          <p className="mt-5 text-sm leading-6 text-amber-100">
            历史版 v0.1.0 尚未公证。若只有这个版本可选，请等待新版本发布。请勿移除系统隔离属性或自行重签名。
          </p>
        </div>
        <div className="grid content-center gap-5">
          <InstallCommand />
          <section className="rounded-md border border-white/10 bg-white/[0.045] p-5">
            <h2 className="font-medium">安装与首次运行</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-white/70">
              <li>打开校验通过的镜像，将 Nerva Input 拖到「应用程序」。</li>
              <li>启动应用，在设置中激活许可证并按需授权辅助功能和输入监控。</li>
              <li>回到编辑器，按 Option + Space 打开 Flow Bar。按 Esc 取消。</li>
            </ol>
          </section>
        </div>
      </section>
    </main>
  );
}
