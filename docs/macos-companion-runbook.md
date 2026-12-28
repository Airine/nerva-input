# 原生输入法与 Flow Bar 排障

入口是磁盘镜像中的 **Nerva Input Native.app**。请使用当前登录账户操作，更新或卸载前切到其他输入法。安装器只在用户确认后修改当前账户的文件，无需管理员权限。

## 正常运行时

1. 用户从系统输入法菜单选择 Best Input。macOS 把输入交给 InputMethodKit，编辑中的文字保留在当前应用的预编辑区。
2. `BestInputIME` 经 XPC 连接当前用户的 `com.bestinput.companion.flowbar`。双方检查对方的应用标识和签名团队。Swift 伴随程序用私有标准输入输出管道调用内置 Rime 引擎。
3. Swift 面板展示候选，焦点留在原输入框。修改或取消输入后旧回复失效。输入法无需监听全局键盘、读写剪贴板或启动 HTTP 服务。
4. 内容已准备好时，Return 或有效候选序号完成上屏。若引擎尚未返回，确认动作只会短暂等待，必要时保留原文。首次验证请等首选出现。

[本地 AI](native-local-ai.md) 配置后，伴随程序通过引擎管理独立的回环模型服务。按 ⌃⇧Return 请求改写，Esc 或 Tab 回到原候选。模型缺失时不影响 Rime。

## 当前账户的文件

| 路径 | 用途 | 卸载后 |
| --- | --- | --- |
| `~/Library/Input Methods/BestInputIME.app` | 系统输入源 | 移除 |
| `~/Applications/BestInputCompanion.app` | 伴随程序、内置引擎和方案 | 移除 |
| `~/Library/LaunchAgents/com.bestinput.companion.flowbar.plist` | 登录时预热服务，按需接收 XPC 请求 | 移除 |
| `~/Library/Application Support/Nerva Input Native/rime-1` | 个人 Rime 运行数据 | 保留 |
| `~/Library/Application Support/Nerva Input Native/models/` | 可选的本地模型 | 保留 |
| `~/.bim` | 原生 AI、命令行及其他客户端的配置 | 保留 |

更新时会识别旧版 `com.bestinput.engine` 的启动配置。对无法识别的配置、符号链接或其他应用占用的路径，安装器会停止并提示冲突。不要直接删除未知文件。如提示恢复未完成，保留 `.nerva-backup-*` 及原目录，提供不含个人信息的错误类别给维护者。

## 常见问题

| 现象 | 下一步 |
| --- | --- |
| 安装完成，菜单中没有 Best Input | 在「系统设置 → 键盘 → 输入法 → 编辑」里添加。更新后若仍未刷新，注销再登录 |
| 输入正常，候选栏没有出现 | 检查输入源是否正确、「登录项与扩展」是否允许后台项目。执行下方只读诊断，确认 `flowAgentLoaded=true` |
| 只有原文或首次响应较慢 | 等候引擎初始化，再输入 `wozaixie code review`。用已安装文件检查命令确认签名和引擎 |
| 系统提示签名损坏或来源不可信 | 暂停安装，重新核对可信来源、文件名和 SHA-256。保留系统安全设置 |
| 更新或卸载时提示输入法正在使用 | 手动切换到其他输入法，再尝试原操作 |
| 卸载后列表仍有旧条目 | 从系统设置中移除旧条目并重新登录。卸载只移除当前用户版本 |

## 分层验收

以下命令在源码仓库根目录运行。第一条只检查本地构建目录里已通过公证的安装器和包内引擎。第二条检查当前登录环境的输入源和后台项目。第三条检查**已安装**的文件、签名、装订和双语解码，最后输出手工测试步骤。

```bash
scripts/install-best-input-ime.sh --check-package
scripts/diagnose-best-input-ime.sh
scripts/verify-native-ime-e2e.sh
```

第一条不安装应用。没有本地构建目录时，请按 [发布手册](release.md) 校验镜像。诊断输出含用户路径，分享前请脱敏。工具不会自动改写输入法选项或关闭编辑器。

真机确认需要单独安排。使用自己新建的空文档，分别在文本编辑、Chrome 和 VS Code 中检查 Tab 切换、Esc 取消、回车只上屏一次、删除、切换窗口时旧候选消失和快捷键透传。测试后恢复原输入源。无头测试不能替代这一步。
