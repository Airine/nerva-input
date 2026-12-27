# 真实 Rime 桥接器

安装 macOS 候选包的用户可以跳过本页。这里是源码构建、命令行评测和打包的准备步骤。需要 C++17 编译器、CMake 3.20+、Git、Python 3.12 与 librime。以下命令在仓库根目录运行。

```bash
brew install cmake librime
tools/rime_bridge/build.sh
PYTHON=python3.12 tools/rime_bridge/fetch_rime_data.sh
export BEST_INPUT_METHOD_RIME_COMMAND="$PWD/tools/rime_bridge/build/best-input-rime-bridge"
export BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR="$PWD/tools/rime_bridge/rime-data"
export BEST_INPUT_METHOD_RIME_USER_DATA_DIR="$(mktemp -d)"
printf '%s\n' wozaixie | "$BEST_INPUT_METHOD_RIME_COMMAND" --stdin luna_pinyin_simp
```

返回一行 JSON，`candidates` 数组中应有「我在写」。第一次可能需要编译方案。`--stdin` 从标准输入读取一行，输入文本不会出现在进程参数里。若另有 librime 安装目录，可在构建前设置 `RIME_PREFIX`。

## 数据来源与可重复构建

[prepare_data.py](prepare_data.py) 从 [rime-prelude](https://github.com/rime/rime-prelude)、[rime-essay](https://github.com/rime/rime-essay) 和 [rime-luna-pinyin](https://github.com/rime/rime-luna-pinyin) 提取固定提交的方案、词库和许可，加入 [项目补充词条](nerva_pinyin.dict.yaml)，并单独生成配置补丁。首次获取需要网络。现有 `rime-data` 不会被覆盖。如需比较更新，用 `--output` 指向新的空闲路径，保留旧目录供核查。

正式打包根据 [data-sha256.json](data-sha256.json) 核对来源文件，清单中的文件缺失或被改动会中止构建，清单外的文件不会进入包内。[分发附带的第三方说明](../../third_party/THIRD_PARTY_NOTICES.txt) 包含 LGPL v3 和 GPL v3 正文。各上游项目的原始声明保存在 `rime-data/licenses/<项目名>`。更换版本时请先核对许可、上游修订和文件清单，再用新的空白用户目录复跑中英混排评测。

- `BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR` 放只读的方案和词典。不要把个人 `~/Library/Rime`、同步目录、`user.yaml` 或已有的用户数据库作为分发来源。
- `BEST_INPUT_METHOD_RIME_USER_DATA_DIR` 放用户生成的数据。上方示例使用临时目录。日常使用可单独设置一个可写目录，默认位于 `~/Library/Application Support/best-input-method/rime`。
- `BEST_INPUT_METHOD_RIME_SCHEMA` 默认使用 `luna_pinyin_simp`。命令行评测应设置 `BEST_INPUT_METHOD_BASELINE=rime`，参见 [CLI 文档](../../docs/cli.md)。

若遇到「Rime baseline unavailable」，依次检查可执行文件、方案和写入权限。用上方的独立命令确认桥接器能返回候选，再执行 `bim eval fixtures/composition_cases.jsonl`。不要为了修复命令行环境去修改系统输入法或全局词库。
