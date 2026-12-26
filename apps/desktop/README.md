# Nerva Input 桌面版使用与排障

[安装和首次激活](../../README.md) · [打包手册](../../docs/release.md) · [独立授权服务](../licensing-worker/README.md)

## 确认安装和权限

将经核验的 **Nerva Input.app** 放在一个固定的应用程序目录，退出旧版本再替换。避免同时从镜像、下载文件夹和应用程序目录启动多个副本。开发者也可从仓库根目录运行下面的命令安装到当前用户的 `~/Applications`，已存在的应用不会被覆盖。

```bash
bash apps/desktop/public/install.sh --install \
  "$HOME/Downloads/Nerva-Input-Desktop-0.1.1-rc.1-arm64.dmg" \
  "$HOME/Downloads/SHA256SUMS.txt"
```

脚本会校验散列、签名、票据和 Gatekeeper 评估，检查应用标识及其与镜像的签名团队是否一致。需要 macOS 命令行开发工具。安装后由你决定何时打开应用。

在「权限和启动检查」中可分别查看两个权限。Input Monitoring（输入监控）供快捷键呼出的 Flow Bar 捕获编辑按键。Accessibility（辅助功能）供写回选中的候选。若授权后仍不可用，请确认授权对象与当前安装路径一致，然后重启应用。只有确认旧记录已失效时才使用「重置授权记录」，该操作会撤销本应用的两项授权。

## 输入和改写

1. 在非密码输入框中定位插入点，按 Option + Space。若快捷键无响应，检查许可证状态、系统权限和快捷键冲突。
2. 输入拼音或英文。上下键选择，Return 确认，1–5 直接选取，Esc 放弃，F2 切换面板边缘。写回对象发生变化或是受保护的输入框时，请返回正确的输入位置再试。粘贴写回可能短暂使用剪贴板，只有内容仍归本次写入所有时才尝试恢复旧内容。
3. 自动云改写默认关闭。按 Command + Return 主动请求，结果出现后 Tab 切换候选组，Return 确认。已生成改写时再次按 Command + Return 会写入首条改写。模型超时或网络不可用时请保留原文，改用本地候选。开启自动改写后，停顿可能触发网络请求。
4. 本地候选由捆绑的 Rime 提供。订阅代理与个人密钥模式涉及不同的服务方和费用。设置自有密钥时使用可信的 HTTPS 服务。不要把真实密钥、许可证、设备信息、输入内容、激活链接或付款截图附到公开问题里。

## 授权与恢复

从付款页打开激活链接后，请前往设置核对密钥来源。链接只预填密钥，点按“激活许可证”并成功后才会替换现有授权。若来源不明，请选择“清除”。

首次激活和续期需要网络。短时离线仅在签名凭证仍有效、且在允许的宽限期内可用。设备名额已满、授权撤销、过期或宽限期结束时，请联网刷新并联系发行方处理。不要清空设备记录来排障。若付款页没有二维码，请等发行方提供有效付款方式。

| 数据 | 本机位置和处理 |
| --- | --- |
| 模型设置 | `~/.bim/env`，包含自行配置的模型密钥，请仅允许本人读取 |
| 授权和设备 | `~/.bim/license.json`、`~/.bim/license-key.enc`、`~/.bim/machine-id.enc`。加密文件依赖当前 macOS 账户的安全存储，旧版本的本机身份可能会被迁移 |
| Rime 数据 | `~/Library/Application Support/Nerva Input/rime-1`。与原生路线的词库分开 |
| 界面偏好 | 当前 macOS 账户的 Electron 应用数据目录 |

更新时保留上述数据。卸载前退出 Nerva Input，在「系统设置 → 隐私与安全性」中撤销两项权限，再把应用移到废纸篓。删除应用不会释放服务器的设备名额或取消订阅。要清理个人数据或迁移设备，请先保存必要的信息并按发行方流程释放设备。不要整目录删除与 CLI 共享的 `~/.bim`。

## 开发者检查

在仓库根目录按 [发布手册](../../docs/release.md) 安装依赖，运行 `npm --prefix apps/desktop run typecheck`、`npm --prefix apps/desktop run lint`、`npm --prefix apps/desktop run test:runtime`、`npm --prefix apps/desktop run electron:build` 和 `npm --prefix apps/desktop run build`。这些检查不启动 Electron 窗口。正式包还会验证内置引擎握手、ASAR 完整性和 Electron 运行策略。授权 Worker 保留在独立目录中，不随 Electron 安装或部署。
