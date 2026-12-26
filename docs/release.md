# 原生输入法构建与发布验收

此分支输出 `Nerva-Input-Native-0.1.1-rc.1-arm64.dmg`。候选版本为 `0.1.1-rc.1`，Python 元数据使用 `0.1.1rc1`。原生与 Electron 线分别构建，文件名、签名宿主和用户安装路径不同。两条线的同名 Python wheel 也应分开存放，在选定发布来源前不要同时上传到包索引。保留已有的 `v0.1.0` 标签和公开资产。

## 1. 准备构建环境

使用 Apple Silicon、macOS 26+、完整 Xcode 与命令行工具、Swift 6、Git、CMake、Homebrew 的 Python 3.12 和带 OpenCC 的 librime。打包环境独立于开发环境，避免引入开发机上的额外 Python 包。以下命令在仓库根目录的全新检出中执行。

```bash
brew install python@3.12 cmake librime
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[dev]' build
python3.12 -m venv build/packaging-env
export NERVA_BUILD_PYTHON="$PWD/build/packaging-env/bin/python"
"$NERVA_BUILD_PYTHON" -m pip install -r tools/packaging/requirements.txt
tools/rime_bridge/build.sh
PYTHON=python3.12 tools/rime_bridge/fetch_rime_data.sh
```

[词库准备](../tools/rime_bridge/README.md) 只需执行一次。若存在旧的 `rime-data`，请先核对来源或换用新的工作目录。分发工具只拷贝校验过的源文件，并在独立临时目录编译方案。其他 Python 发行方式可能缺少脚本要求的 CPython 许可文件。

## 2. 无头验证

```bash
scripts/smoke-macos-product.sh
python -m build --wheel --outdir dist
```

冒烟脚本包括 Python 测试、IME、Flow Bar、XPC 和安装计划的 Swift 测试、真实 Rime 评测及三个应用的 Release 编译与目录检查，最后调用 `scripts/build-native-dmg.sh --dry-run`。若只需检查打包可直接单独运行该命令。干跑会创建临时目录并在结束时回收，不生成可分发镜像，不使用发布身份，不提交公证，不切换输入源或打开应用窗口。部署或安装必须另行安排。

## 3. 正式构建

仅由获授权的维护者执行。需预先在本地钥匙串配置有效的 Developer ID Application 身份、对应团队和 `notarytool` 存储配置。不要在命令参数、构建日志、Git 或 CI 文件里写入密码、私钥或真实个人配置。以下值是说明用的占位符。正式命令会向 Apple 提交待公证文件。

```bash
export NERVA_SIGNING_KEYCHAIN="$HOME/Library/Keychains/example-signing.keychain-db"
export NERVA_SIGNING_TEAM="YOUR_TEAM_ID"
export NERVA_NOTARY_PROFILE="YOUR_STORED_PROFILE"
scripts/build-native-dmg.sh --release
```

签名从内向外完成，所有可执行代码启用 Hardened Runtime 和安全时间戳。签署 Rime、Python、IME 和 Companion，先对两个内置应用公证装订，再封装并签署安装器，分别公证装订安装器和 DMG。安装器的 `--check-package` 会校验内置签名和真实双语解码，不执行安装。 镜像本身使用 Developer ID 签名和时间戳。在 SHA-256 清单生成前，脚本用只读、禁止浏览和自动打开的方式挂载最终镜像并复核载荷。

中断后保留 `build/native-0.1.1-rc.1/verification.json` 与原始暂存目录。已经保存提交 ID 且原归档未改动时，用相同配置执行 `scripts/build-native-dmg.sh --resume`。若显示 `Submitting` 而没有 ID，先查 Apple 提交历史，不能假定提交失败。公证拒绝时检查对应日志并修复后在新工作目录构建。脚本拒绝覆盖现有输出。

## 4. 交付前复验

```bash
cd .release/native-0.1.1-rc.1
dmg="Nerva-Input-Native-0.1.1-rc.1-arm64.dmg"
shasum -a 256 -c SHA256SUMS.txt
hdiutil verify "$dmg"
codesign --verify --deep --strict "$dmg"
xcrun stapler validate "$dmg"
spctl -a -vvv -t open --context context:primary-signature "$dmg"
```

同目录的 `verification.json` 保存 Apple 提交 ID 和状态、最终摘要、装订与只读验收记录。检查所有状态为 `Accepted`，挂载复核已完成，禁入标记计数为零，Gatekeeper 返回 `Notarized Developer ID`。装订会改变文件内容，请以最终目录的清单为准。`build/`、`.release/`、`dist/` 和所有本地凭据都不得进入 Git。

还需在专用账户手工验证安装、首次输入源注册、编辑器内候选定位与焦点、错误恢复、升级和卸载。参见 [原生排障手册](macos-companion-runbook.md)。 检查包内第三方许可与相应源码提供方式，确认支持的最低系统和发布说明。签名公证通过不能说明用户交互或网络服务已通过验收。脚本只保留本地成品，不推送 Git、不创建 Release。

参考 [Apple 公证流程](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) 与 [Apple 分发签名说明](https://developer.apple.com/documentation/xcode/creating-distribution-signed-code-for-the-mac)。
