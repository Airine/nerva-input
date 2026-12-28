# Python CLI 与终端界面

使用 macOS 安装包时无需操作本页。Python 发行包名为 `best-input-method`，`bim` 和 `best-input-method` 是等价命令。单独安装 wheel 不包含图形应用、Rime 桥接器或词库。

## 第一次运行

在仓库根目录准备 Python 3.12 环境。为避免修改日常配置，可先把 `BIM_HOME` 指向一个独立目录。

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[dev]'
export BIM_HOME="$(mktemp -d)"
bim config init
bim config
bim serve --dry-run
```

`bim config` 只显示路径。`init` 会补齐缺失文件并保留已有配置，`--force` 会重写模板。持久使用时可在新终端取消临时的 `BIM_HOME` 并再执行一次 `bim config init`，默认目录是 `~/.bim`。

按 [桥接器说明](../tools/rime_bridge/README.md) 构建可执行文件并下载固定词库。回到仓库根目录，保持虚拟环境已激活。

```bash
export BEST_INPUT_METHOD_BASELINE=rime
export BEST_INPUT_METHOD_RIME_COMMAND="$PWD/tools/rime_bridge/build/best-input-rime-bridge"
export BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR="$PWD/tools/rime_bridge/rime-data"
export BEST_INPUT_METHOD_RIME_USER_DATA_DIR="$BIM_HOME/rime"
bim eval fixtures/composition_cases.jsonl
```

首次编译词库需要几秒钟。请确认显示真实的 Rime 基线及 5 条首选全对。评测集为空、首选错误或配置异常时命令退出码非零。这 5 条仅用于回归检查，不能代表一般输入准确率。

本分支默认使用真实 Rime。若桥接器或方案缺失，程序会返回错误和修复提示。仅运行模拟用例时可显式设置 `BEST_INPUT_METHOD_BASELINE=mock`。

## 配置与隐私

进程环境变量优先，其次是 `$BIM_HOME/env` 中允许的配置项，最后是 `$BIM_HOME/config.toml`。`env` 只接受每行一个 `NAME=value`，不会执行 shell 表达式。不要把环境文件放到仓库，目录权限建议为 0700，文件 0600。

- 在 `config.toml` 的 `[baseline]` 中填写 `rime_command`、`rime_shared_data_dir` 和 `rime_user_data_dir` 的绝对路径，即可在其他目录启动。应使用项目自带的 `best-input-rime-bridge`，以便通过标准输入传递文本。
- 本地候选无需模型密钥。仅在希望使用云功能时，将 `DEEPSEEK_API_KEY` 直接写入受保护的 `env` 文件，模型、地址与超时由 `[deepseek]` 配置。启用云处理会把待处理文本及相应上下文发送给服务商。避免输入敏感内容。
- 使用终端中的 `bim` 打开交互界面。Ctrl+L 请求重排，Ctrl+R 请求改写。输入变动后过期结果会被丢弃，网络失败可继续使用本地候选。
- Ctrl+G 接数字复制候选，Ctrl+O 接数字复制改写。复制会更改剪贴板。Return 可以进入 tmux 目标选择，方向键选择，Return 确认，Esc 取消。若无可用目标，可能回退到复制。可在 `[tmux]` 设置 `send = false` 关闭发送。保留 `enter = false` 可避免向目标追加回车。

## 原生本地 AI

用 `bim local-model status` 检查模型和运行时。下载、启动、探活、60 条用例评测及原生输入法的云处理开关见 [本地 AI 指南](native-local-ai.md)。

## 本地服务与排障

`bim serve --dry-run` 只校验地址和端口。需要调试协议时，在已配置 Rime 的终端运行 `bim serve`，再从另一个终端检查。

```bash
curl --fail --silent http://127.0.0.1:8765/health
curl --fail --silent -H 'Content-Type: application/json' \
  --data '{"raw":"wozaixie code review"}' http://127.0.0.1:8765/decode
```

开发服务仅接受 IPv4 回环地址，默认端口 8765，拒绝带浏览器 Origin 的请求，限制请求体为 64 KiB。命令行开发模式没有会话鉴权，同机其他进程也可调用。不要代理到公网。在用完后按 Ctrl+C 结束。原生输入法通过 XPC 和私有管道解码，无需启动这个 HTTP 服务。

端口占用时可换用 `bim serve --port 8876`，并同步调整调试地址。若配置解析失败，先用 `bim config` 定位文件，检查 TOML、模型超时和端口。排障只需提供版本、错误类别与最小示例，勿上传个人词库、输入记录或凭据。
