# Nerva Input · 原生 macOS 输入法

在同一个输入框里写拼音和英文。输入 `wozaixie code review`，Flow Bar 的首选是「我在写 code review」。按回车上屏，原应用始终是输入目标。

此分支面向想在 macOS 输入法菜单里选择 **Best Input** 的用户。候选由随包分发的 Rime 在本机生成。安装包包含 InputMethodKit 输入法、Swift 候选栏和引擎，无须另装鼠须管、Python、Node 或大模型服务，也无须激活码、输入监控或辅助功能权限。

> 本文对应 `0.1.1-rc.1` 候选版，适用于 **Apple Silicon、macOS 26 或更高版本**。下载前请核对版本和文件名。[历史发布页](https://github.com/Airine/nerva-input/releases) 中的 `v0.1.0` 是早期桌面产品，不能按本页步骤安装。当前候选包尚未公开发布。

## 安装与首次输入

1. 从同一可信发布渠道取得 `Nerva-Input-Native-0.1.1-rc.1-arm64.dmg` 和 `SHA256SUMS.txt`。在两者所在目录运行 `shasum -a 256 -c SHA256SUMS.txt`。出现校验失败、签名警告或名称不符时请停止安装。
2. 使用当前登录账户打开镜像里的 **Nerva Input Native**，选择「安装或更新」。更新前先切换到其他输入法。安装器会核对内置应用签名、测试双语解码，再为当前账户安装文件和注册 Flow Bar 后台项目。
3. 从菜单栏的输入法菜单选择 **Best Input**。若找不到，请到「系统设置 → 键盘 → 输入法 → 编辑」中添加。系统列表未刷新时，注销再登录。安装器不会强制切换你正在使用的输入法。
4. 在一个新的空白文档中输入 `wozaixie code review`。等待候选出现后按回车，确认只写入「我在写 code review」一次。

| 编辑时 | 操作 |
| --- | --- |
| 拼音中保留英文间隔 | 按空格，继续输入 |
| 切换候选 | 按 Tab 循环，或按 1–9 选取已有候选。候选未就绪或序号不存在时保持预编辑 |
| 标点上屏 | 输入逗号、句号、问号等独立标点时，按当前候选和原标点一起上屏。拼音隔音符 `'` 保留在预编辑中 |
| 修订、取消 | 按删除键退一字，或按 Esc 取消整段预编辑 |
| 上屏 | 按 Return 确认。引擎暂不可用时保留原文，避免丢字 |

## 可选的本地 AI

默认本地模型是 **Qwen3-4B-Instruct-2507**（Q4_K_M，约 2.50 GB）。配置模型后，暂停输入约 150 ms 会自动重排。预编辑时按 **⌃⇧Return** 改写，按数字键或 Return 采用，Esc 或 Tab 返回原候选。默认不会联网下载或切换到云服务，未安装模型时继续使用 Rime。详见 [模型下载、实测与隐私配置](docs/native-local-ai.md)。

## 诊断与卸载

候选栏没有出现时，先确认当前输入源和「登录项与扩展」中的后台项目。更新后可注销再登录。遇到文件冲突时保留原文件和安装器留下的备份，[按诊断手册检查](docs/macos-companion-runbook.md)。

卸载时先选择另一输入法，再从同一份镜像打开安装器，选择「卸载…」并确认。卸载移除当前账户的输入法、伴随程序和后台项目，保留个人词库与命令行配置。请勿删除整个 `~/.bim`，其他客户端可能也在使用它。

## 选择适合的入口

| 入口 | 用途 |
| --- | --- |
| 本分支，基于 `main` | 系统输入源、Swift Flow Bar、本地 Rime。通过签名校验的 XPC 和私有管道通信 |
| [独立的 Electron 桌面分支](https://github.com/Airine/nerva-input/tree/codex/electron-next-desktop) | 在远端独立维护，提供全局快捷键、可选云改写和商业授权。请使用该分支的安装包与说明 |
| [Python 命令行和终端界面](docs/cli.md) | 开发调试、评测，或按需调用 DeepSeek 重排和改写。云功能可能发送输入内容 |

两条产品线各自打包。历史的 Swift 伴随程序和 TUI 分支用于查阅演进过程。早期设计与命令保存在 [docs/plans](docs/plans/README.md)。

## 从源码开始

在仓库根目录执行。以下命令只运行 Python 测试，不安装输入法或修改系统设置。

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[dev]'
python -m pytest -q
```

要试用真实拼音，请继续阅读 [Rime 编译与数据准备](tools/rime_bridge/README.md) 和 [CLI 使用指南](docs/cli.md)。维护者可按 [构建、验收与公证](docs/release.md) 运行无头检查和正式打包。

## 开源许可

Copyright 2026 Aaron Tian. 本项目源码按 [Apache License 2.0](LICENSE) 授权，参见 [NOTICE](NOTICE)。Rime、词库、OpenCC 和其他依赖各自保留原有许可，分发前请检查包内的第三方声明。
