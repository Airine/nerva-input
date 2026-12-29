# 原生输入法的本地重排与改写

输入法始终先显示 Rime 和英文词典候选。默认模式只检查本地模型。缺少模型、服务启动失败、超时或结果不合格时，原候选仍可选。安装、启动和打字都不会下载权重，已有 DeepSeek Key 也不会自动启用云处理。

## 使用

| 预编辑中的操作 | 结果 |
| --- | --- |
| 停顿约 150 ms | 如模型已就绪，异步重排当前候选。继续打字、删除、手选或上屏都会让旧结果失效 |
| **Control + Shift + Return**（⌃⇧Return） | 改写当前选择的文本。加载时仍可确认原候选。成功后显示 1–2 条改写，失败时显示原因 |
| Return 或数字键 | 确认当前候选或选中对应编号。改写组最多 2 条 |
| Esc 或 Tab | 在改写组、加载或提示状态下恢复先前的候选和选择。平常仍分别取消预编辑和循环候选 |

仅在非空预编辑中识别这个组合，不注册全局热键。保留 ⌘Return 和 Ctrl+R 给应用使用。若宿主应用或自定义键盘映射优先截获 ⌃⇧Return，输入法可能收不到事件。

## 一键下载与实测

在仓库根目录按 [README](../README.md) 准备 Python 3.12 的 `.venv`。需要支持所选 Qwen 模型、JSON Schema 和聊天模板参数的 [llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)，可用 `brew install llama.cpp` 单独安装。检查配置可用 `bim local-model status`，它不联网。若只准备了打包环境，可在根目录用 `PYTHONPATH=src .venv/bin/python -m best_input_method local-model status`。

**以下命令默认下载 Qwen3-4B-Instruct-2507（约 2.50 GB）**，校验通过后启动一个隔离的本地服务，预热两个槽，运行 [60 条用例](../fixtures/local_ai.jsonl)，最后回收服务。权重留在用户目录。

```bash
scripts/benchmark-local-qwen.sh
```

也可以将下表中的模型 ID 作为唯一参数。脚本要求已安装运行时，支持通过 `NERVA_BUILD_PYTHON` 指定解释器。它不安装输入法或连接实际打字会话。

| 模型 ID | Q4_K_M 文件 | 十进制大小 |
| --- | --- | --- |
| `qwen3-4b-instruct-2507`（默认） | [Qwen3-4B-Instruct-2507](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/blob/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf) | 2.50 GB |
| `qwen3.5-4b` | [Qwen3.5-4B](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/blob/main/Qwen3.5-4B-Q4_K_M.gguf) | 2.74 GB |
| `qwen3.5-2b` | [Qwen3.5-2B](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/blob/main/Qwen3.5-2B-Q4_K_M.gguf) | 1.28 GB |
| `qwen3.5-9b` | [Qwen3.5-9B](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/blob/main/Qwen3.5-9B-Q4_K_M.gguf) | 5.68 GB |

[模型清单](../src/best_input_method/llm/models.py) 固定上游修订、大小和 SHA-256。只取文本 GGUF，不取 mmproj。下载写到 `~/Library/Application Support/Nerva Input Native/models/`，中断后重跑相同命令即可从 `.part` 续传。服务器忽略 Range 时从头下载，校验通过才会原子替换。手动放置同名文件也要通过校验。已有正式文件校验失败时先核对来源并移走损坏文件。权重不会进入 Git 或 DMG。

逐项调试可分别运行下列命令。最后一个端口号请替换为前台启动时打印的值。

```bash
bim local-model download --model qwen3-4b-instruct-2507
bim local-model benchmark --model qwen3-4b-instruct-2507
bim local-model start --model qwen3-4b-instruct-2507
# 在另一个终端检查服务，前台 Ctrl+C 结束
bim local-model health --port 12345
```

Benchmark 每类 10 条，覆盖技术混排、条件、英文占比高、口语、拼写和指令式输入。30 条重排使用固定候选，30 条改写使用原句，共用生产提示、Schema 和校验器。重排的正确序号只供评分使用。24 条需要提权，用 promotion_hits / promotion_needed 衡量。另 6 条首选已正确，用 keep_hits / keep_needed 衡量。top1_hits 是两类首选命中总数。术语按含保护词的样本计数，分母为 with_terms。报告按路由列出首段有效内容和完整结果的 P50/P95/最大毫秒数、样本数、结构通过数、护栏接纳数、中文与关键词保留数、思考泄漏数和服务进程采样 RSS。耗时从发出流式请求开始，排除预热和预编辑防抖。为观察慢样本，基准上限为 20 秒。规则得分不能代替人工语义检查，采样 RSS 也不能代表完整 GPU 峰值。TTFT 小于 100 ms 是待实测目标。

## 原生配置与隐私

默认使用 `qwen3-4b-instruct-2507`。已有的显式模型选择保持不变。要切换模型，在 `~/.bim/config.toml` 中新增或编辑以下区段。下载或更改配置后重启伴随程序或重新登录。CLI 的前台测试服务独立运行，日常使用由伴随程序自己启动。

```toml
[ai]
mode = "local"
model = "qwen3-4b-instruct-2507"
idle_seconds = 900
# server = "/absolute/path/to/llama-server"
# gguf = "/absolute/path/to/trusted-custom.gguf"
```

- `local` 仅用本地模型。运行时优先查找伴随程序的 `Contents/Resources/bin/llama-server`，然后是配置的路径、Homebrew 路径与 PATH。当前构建没有附带 llama-server。自定义 `gguf` 覆盖清单路径，须自行核实来源和摘要。选择清单模型时删除该覆盖项。
- `offline` 只用 Rime 和英文词典，禁用模型进程与云调用。
- **`deepseek` 会把未上屏的输入、候选、保护术语和改写文本发送到配置的云服务**，包含停顿后自动触发的重排。云重排返回排序和纠错文本，最多 64 tokens。仅在接受该行为时选用。按 [CLI 隐私说明](cli.md) 在权限 0600 的 `~/.bim/env` 配置 `DEEPSEEK_API_KEY`。没有 Key 时只保留基线。
- 对应环境变量为 `BEST_INPUT_METHOD_AI`、`BEST_INPUT_METHOD_LOCAL_MODEL`、`BEST_INPUT_METHOD_IDLE_SECONDS`、`BEST_INPUT_METHOD_LLAMA_SERVER` 和 `BEST_INPUT_METHOD_GGUF`。桌面登录项通常不会继承终端里的 export，优先用配置文件。

## 运行与验证边界

沙盒 IME 只经双向签名校验的 XPC 送出快照和请求。Companion 持有私有管道，引擎在管道生命周期内负责常驻 Rime 桥和可选模型子进程。模型绑定随机 IPv4 回环端口，关闭 Web UI 和思考模式，每次启动自动生成临时访问令牌，不持久化用户提示或 KV 文件。空闲默认 15 分钟回收，下一次需要模型时重新预热。运行中崩溃后至少等待 30 秒再重试。Companion 为引擎和子进程建立独立进程组，退出或管道出错时向整组发 SIGTERM，等待 900 ms 后强制回收残留进程。

旧版单行 `{"raw":"wo"}` 保持同步。新帧使用 `id`、`path`、`body`，回包带相同 ID，允许乱序。引擎先返回离线候选，再按候选内容选择本地请求模式。

| 模式 | 模型输出 | 槽位 | 输出上限 | 引擎超时 |
| --- | --- | --- | --- | --- |
| 常规重排 | `{"pick":2}`，范围为 1 到实际候选数 | 1 | 6 tokens | 650 ms |
| 拼音还原 | `{"text":"你好"}`，保留原始术语 | 1 | 随输入长度变化，最多 192 tokens | 2.5 秒 |
| 主动改写 | `{"rewrites":["…"]}` | 0 | 192 tokens | 2.5 秒 |

重排只移动选中项，其余候选顺序不变。只有一项完整候选时，本地引擎直接保留该候选，不为它唤醒模型或发起推理。独立输入的两音节错拼没有上下文，保留 Rime 的同音词顺序供手选。只有首选仍包含原始输入中未受保护的小写拼音片段，且能推断出音节边界时，才启用本地还原。离线输入单段超过 128 个字符时直接保留原文。还原请求最多处理 192 个字符，每段拼音不超过 128 个字符，带原始拼音、英文术语和分段读音提示。可用时从常驻 Rime 桥查询短词，遇忙或超时则使用音节提示。模型输出须符合各段合法切分的最少和最多音节数（例如 `yue` 可解作「月」或「余额」）、英文大小写和顺序、已解出的连续汉字片段及句末标点。通过校验后首选改为还原文本，原候选按原顺序保留，合计最多 9 项。还原请求未通过校验或超时会保留原候选。

两个槽位均预热静态前缀、启用缓存、关闭思考，使用严格 JSON Schema。重复请求会取消同槽旧任务，`/cancel` 可按 `body.target` 指定单个 ID。IME 再核对代次和原始输入，避免删回相同拼音后收到旧候选。未配置或响应失败时无需另开 HTTP 开发服务。

执行 `scripts/smoke-macos-product.sh` 进行无头检查。匿名 XPC 测试在项目虚拟环境中使用模拟模型服务，亦可通过 `NERVA_TEST_NATIVE_ENGINE` 指向已经构建的独立冻结引擎以测试真实 Rime。签名安装、应用快捷键透传和真实 Metal 推理须单独验收。
