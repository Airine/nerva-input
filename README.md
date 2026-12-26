# Nerva Input · Electron 桌面版

按 **Option + Space** 呼出 Flow Bar，在当前输入框里用拼音混写英文。例如输入 `wozaixie code review`，选择「我在写 code review」。需要换一种说法时，可以主动请求云端改写。

这个分支基于 `codex/electron-next-desktop`，包含 Electron 主进程、Next.js 界面、Swift 辅助程序、本地 Python/Rime 引擎，以及独立维护的授权 Worker。安装后通过快捷键调用，系统输入法菜单保持原样。希望使用 macOS 原生输入法的用户可查看 [main 分支](https://github.com/Airine/nerva-input/tree/main)。

> 当前文档适用于 **Apple Silicon、macOS 26 或更高版本** 的 `0.1.1-rc.1` 候选包。此版本尚未公开发布。[历史发布页](https://github.com/Airine/nerva-input/releases) 的 `v0.1.0` 不具备本版的签名、安装与自包含引擎保障。

## 安装、激活和试用

1. 从同一可信来源取得 `Nerva-Input-Desktop-0.1.1-rc.1-arm64.dmg` 与 `SHA256SUMS.txt`，在文件所在目录执行 `shasum -a 256 -c SHA256SUMS.txt`。若校验或 macOS 安全检查失败，停止安装并重新获取文件。
2. 打开镜像，把 **Nerva Input.app** 拖到「应用程序」或 `~/Applications`，推出磁盘后再打开应用。内置引擎无需单独安装 Python、Homebrew 或鼠须管。
3. 在设置中输入已有许可证，联网完成首次激活。正式桌面版使用有效的设备授权。如果付款页没有二维码，请联系发行方获取授权信息，勿向未知收款方付款。
4. 按需开启「输入监控」供 Flow Bar 捕获按键，开启「辅助功能」供所选候选写回目标应用。如 macOS 要求，退出并重新打开 Nerva Input。以后可在系统设置中撤销。
5. 在空白文档里按 **Option + Space**，试输 `wozaixie code review`。用上下键选择，Return 上屏，或按 1–5 直接选候选。Esc 取消。若目标窗口已改变，请重新定位输入框后再试。

## 本地输入和云改写

- 拼音候选由本地引擎提供。**自动云改写默认关闭**。按 Command + Return 请求改写，结果就绪后按 Tab 切换候选组，按 Return 确认。再次按 Command + Return 会提交第一条已就绪的改写。
- 云改写会发送相应文本给配置的服务商或订阅代理，请勿提交密码和敏感内容。激活、授权刷新以及使用情况上报也会联网。许可证与设备标识通过 macOS 支持的 Electron `safeStorage` 加密保存。自行配置的模型密钥保存在个人配置目录中，应限制文件权限。
- 服务端撤销、到期、解绑或拒绝设备授权时，桌面端会停用旧授权。只有联网失败、超时或服务端 5xx 才可在已签名的离线期限内继续使用。恢复网络后，在设置中刷新授权。设备已解绑时需重新激活。
- 无有效授权、权限未生效或服务暂不可用时，请按 [桌面版使用与排障](apps/desktop/README.md) 处理。卸载前先退出应用并撤销权限，再移除应用本体。保留共享的 `~/.bim` 以免丢失个人配置或设备身份。

## 开发与验收

在仓库根目录用 Python 3.12 和 Node.js 24 运行本地测试。以下命令不会启动桌面应用、激活设备或部署 Worker。

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[dev]'
python -m pytest -q
npm --prefix apps/desktop ci
npm --prefix apps/desktop run typecheck
npm --prefix apps/desktop run lint
npm --prefix apps/desktop run test:runtime
npm --prefix apps/licensing-worker ci
npm --prefix apps/licensing-worker run typecheck
npm --prefix apps/licensing-worker test
```

- [真实 Rime 词库与桥接器](tools/rime_bridge/README.md) · [Python 命令行和终端界面](docs/cli.md)
- [打包、签名和分发验收](docs/release.md) · [授权 Worker 运维边界](apps/licensing-worker/README.md)
- [历史设计记录](docs/plans/README.md)。本分支保留早期原生 IME 源码用作兼容性编译检查，不随桌面应用安装。

## 开源许可

Copyright 2026 Aaron Tian. 源码按 [Apache License 2.0](LICENSE) 授权，参见 [NOTICE](NOTICE)。Electron、Chromium、Rime、词库和其他依赖各自保留原有许可。使用发行方的在线服务和现成桌面包需另行获得相应授权。
