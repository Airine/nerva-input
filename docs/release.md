# Electron 桌面版构建与发布验收

此分支输出 `Nerva-Input-Desktop-0.1.1-rc.1-arm64.dmg`。候选版本为 `0.1.1-rc.1`，Python 元数据使用 `0.1.1rc1`。原生与 Electron 线分别构建，文件名、签名宿主和用户安装路径不同。两条线的同名 Python wheel 也应分开存放，在选定发布来源前不要同时上传到包索引。保留已有的 `v0.1.0` 标签和公开资产。

## 1. 准备构建环境

使用 Apple Silicon、macOS 26+、完整 Xcode 与命令行工具、Swift 6、Git、CMake、Homebrew 的 Python 3.12 和带 OpenCC 的 librime。另需 Node.js 24、npm 和锁文件指定的 Electron 运行时。请保留桌面目录的干净状态，不放置本地 dotenv 文件。打包环境独立于开发环境，避免引入开发机上的额外 Python 包。以下命令在仓库根目录的全新检出中执行。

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
npm --prefix apps/desktop ci
npm --prefix apps/licensing-worker ci
export NEXT_TELEMETRY_DISABLED=1
```

[词库准备](../tools/rime_bridge/README.md) 只需执行一次。若存在旧的 `rime-data`，请先核对来源或换用新的工作目录。分发工具只拷贝校验过的源文件，并在独立临时目录编译方案。其他 Python 发行方式可能缺少脚本要求的 CPython 许可文件。

## 2. 无头验证

Apple Silicon 在运行前会验证动态库的代码页。改写依赖路径后，干跑只为临时目录内的桥接器动态库重建本机代码封印，结束后随目录清除。正式构建始终使用 Developer ID 逐层签名，不允许回退。

```bash
scripts/smoke-macos-product.sh
python -m build --wheel --outdir dist
```

冒烟脚本包括 Python 测试、Swift 伴随程序测试和历史 IME Release 编译、Worker 类型检查与离线测试、真实 Rime 评测、桌面 TypeScript、ESLint、Node 主进程协议测试、Next 静态导出、Electron 目录与签名策略检查，最后调用 `scripts/build-desktop-dmg.sh --dry-run`。若只需检查打包可直接单独运行该命令。干跑会创建临时目录并在结束时回收，不生成可分发镜像，不使用发布身份，不提交公证，不切换输入源或打开应用窗口。部署或安装必须另行安排。

干跑也会预编译内置的 Rime 方案，验证 `rime-data/build/luna_pinyin_simp.schema.yaml` 与包内第三方说明，使用临时 HOME 和系统 PATH 执行冻结后的 `best-input-engine --self-test`。桥接器的运行时搜索路径和构建机依赖不得残留。干跑不会打开应用或调用真实授权服务。

## 3. 正式构建

仅由获授权的维护者执行。需预先在本地钥匙串配置有效的 Developer ID Application 身份、对应团队和 `notarytool` 存储配置。不要在命令参数、构建日志、Git 或 CI 文件里写入密码、私钥或真实个人配置。以下值是说明用的占位符。正式命令会向 Apple 提交待公证文件。

### 桌面版公开配置

正式构建从 `NERVA_PUBLIC_CONFIG_FILE` 指向的受保护文件中只选取以下五个字段。每个字段正好一行 `NAME=value`，不要执行该文件或用 shell 批量导入。即使是可嵌入应用的线上地址或公钥也不入库。保留示例与测试中的占位符。

| 变量 | 要求 |
| --- | --- |
| `NERVA_LICENSE_API_URL` 和 `NEXT_PUBLIC_NERVA_LICENSE_API_URL` | 两行相同的 HTTPS 授权服务地址，无查询参数、账号和末尾斜线 |
| `NERVA_ENTITLEMENT_PUBLIC_KEY` | 仅验证用途的 P-256 EC 公钥 JWK，含 `kty`、`crv`、`x`、`y`，不得含私钥 |
| `NEXT_PUBLIC_NERVA_PAYMENT_PROVIDER` | `wechat_manual` 或 `stripe` |
| `NEXT_PUBLIC_NERVA_WECHAT_QR_IMAGE_URL` | 可信 HTTPS 图片或站内图片路径。未开通时仍须提供这一行，值可留空，此时不显示付款码 |

镜像内 `Contents/Resources/config/license.json` 只包含授权服务地址和公开验证键。`NEXT_PUBLIC_` 字段进入页面静态构建。应用和页面均不得包含 Worker 密钥、测试账号或数据库配置。打包不会运行 Wrangler、发起真实激活或发布站点。请独立验证 [Worker 配置和授权流程](../apps/licensing-worker/README.md)。

```bash
export NERVA_SIGNING_KEYCHAIN="$HOME/Library/Keychains/example-signing.keychain-db"
export NERVA_SIGNING_TEAM="YOUR_TEAM_ID"
export NERVA_NOTARY_PROFILE="YOUR_STORED_PROFILE"
export NERVA_PUBLIC_CONFIG_FILE="$HOME/.config/nerva/desktop-public.env"
scripts/build-desktop-dmg.sh --release
```

签名从内向外完成，所有可执行代码启用 Hardened Runtime 和安全时间戳。签署 Rime、Python、Swift 辅助程序、Electron 框架与 Helper，最后签署主应用。应用归档和镜像分别提交公证。检查渲染器资源、ASAR 完整性、Electron fuses、最小系统版本、安装包公开配置及签名引擎的真实随机端口握手。 镜像本身使用 Developer ID 签名和时间戳。在 SHA-256 清单生成前，脚本用只读、禁止浏览和自动打开的方式挂载最终镜像并复核载荷。

中断后保留 `build/desktop-0.1.1-rc.1/verification.json` 与原始暂存目录。已经保存提交 ID 且原归档未改动时，用相同配置执行 `scripts/build-desktop-dmg.sh --resume`。若显示 `Submitting` 而没有 ID，先查 Apple 提交历史，不能假定提交失败。公证拒绝时检查对应日志并修复后在新工作目录构建。脚本拒绝覆盖现有输出。

## 4. 交付前复验

复审者可在仓库根目录运行独立检查。只需从可信渠道确认预期的开发团队 ID，无需签名钥匙串、Apple 公证配置或授权服务配置。参数可以省略，默认读取本分支的本地输出。

```bash
NERVA_SIGNING_TEAM="YOUR_TEAM_ID" python3.12 tools/packaging/verify_release.py \
  ".release/desktop-0.1.1-rc.1"
```

工具先核验清单和签名发布者，再以只读方式挂载镜像。它检查每个 Mach-O 文件的安全时间戳、Hardened Runtime、arm64 架构和最低系统，并在临时主目录禁止外连、限制读取外部 Rime 依赖，运行已签名引擎的双语自检。它不会打开图形应用或安装文件。

也可以单独复核镜像外层。

```bash
cd .release/desktop-0.1.1-rc.1
dmg="Nerva-Input-Desktop-0.1.1-rc.1-arm64.dmg"
shasum -a 256 -c SHA256SUMS.txt
hdiutil verify "$dmg"
codesign --verify --deep --strict "$dmg"
xcrun stapler validate "$dmg"
spctl -a -vvv -t open --context context:primary-signature "$dmg"
```

交付时一并保留 [THIRD_PARTY_NOTICES.txt](../third_party/THIRD_PARTY_NOTICES.txt)，其中列出三份 Rime 数据的源仓库和修订、包内源码和署名位置，并附 LGPL v3 和 GPL v3 正文。镜像本身带有词库来源与各运行时的许可文件。SHA256SUMS.txt 仅用于核验最终 DMG。公开分发前，将对应分支源码及第三方说明一并提供给审阅者。

同目录的 `verification.json` 保存 Apple 提交 ID 和状态、最终摘要、装订与只读验收记录。检查所有状态为 `Accepted`，挂载复核已完成，禁入标记计数为零，Gatekeeper 返回 `Notarized Developer ID`。装订会改变文件内容，请以最终目录的清单为准。`build/`、`.release/`、`dist/` 和所有本地凭据都不得进入 Git。

还需在测试账户手工验证拖入应用、激活与离线宽限、授权拒绝及恢复、快捷键、密码框、焦点切换、写回、删除应用及设备释放。若启用收款，还需确认付款码、支付回调与售后流程。 检查包内第三方许可与相应源码提供方式，确认支持的最低系统和发布说明。签名公证通过不能说明用户交互或网络服务已通过验收。脚本只保留本地成品，不推送 Git、不创建 Release。

参考 [Apple 公证流程](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) 与 [Apple 分发签名说明](https://developer.apple.com/documentation/xcode/creating-distribution-signed-code-for-the-mac)。
