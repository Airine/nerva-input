export function InstallCommand() {
  return (
    <div className="rounded-md border border-white/10 bg-white/[0.045] p-5">
      <h2 className="text-base font-medium text-white/90">校验下载内容</h2>
      <p className="my-3 text-sm leading-6 text-white/65">
        将桌面版 DMG 和同一版本的 SHA256SUMS.txt 放在一个空文件夹中。在该文件夹的终端中运行以下命令。
        确认桌面版文件名后显示 OK，再打开镜像。
      </p>
      <pre className="overflow-x-auto rounded-md border border-white/10 bg-[#08080a] p-4 text-sm text-emerald-100">
        <code>shasum -a 256 -c SHA256SUMS.txt</code>
      </pre>
    </div>
  );
}
