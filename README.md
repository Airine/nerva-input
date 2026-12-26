# Best Input Method

TUI prototype for a bilingual Chinese-English input method experiment.

## Run

```bash
python -m pip install -e ".[dev]"
bim
```

Type examples:

```text
wozaixie code review
wozaixie pull request
diyibanyouxianchangshi rime ruguo rime jieruchengbenyingxiang tui sudu keyixianzuo mock builtin baseline
```

Composition mode assumes spaces at Chinese/English and punctuation boundaries. For example, `wozaixie code review` can become `我在写 code review`, while `wozaixiecodereview` is treated as one pinyin segment in the v1 prototype.

Key bindings:

- `Ctrl+L`: rerank current candidates with DeepSeek.
- `Ctrl+R`: explicitly rewrite the current top candidate with DeepSeek.
- `Enter`: send the current top rewrite or candidate to the target tmux pane when running inside tmux.
- `Ctrl+G`, then `1`..`9`: copy the numbered local candidate.
- `Ctrl+O`, then `1`..`9`: copy the numbered rewrite candidate.
- `Ctrl+Q`: quit.

## CLI App Config

The installable CLI command is `bim`. The longer `best-input-method` command remains
available as an alias.

Initialize app-local config:

```bash
bim config init
```

This creates:

```text
~/.bim/config.toml
~/.bim/env
```

`~/.bim/config.toml` stores normal app settings:

```toml
[deepseek]
base_url = "https://api.deepseek.com"
model = "deepseek-v4-flash"
timeout_seconds = 10

[baseline]
type = "rime"
rime_command = "/absolute/path/to/best-input-rime-bridge"
rime_schema = "luna_pinyin_simp"

[tmux]
send = true
enter = false

[service]
host = "127.0.0.1"
port = 8765
```

`~/.bim/env` stores secrets and local env-style overrides:

```bash
DEEPSEEK_API_KEY=sk-...
```

Real shell environment variables still have highest priority, then `~/.bim/env`,
then `~/.bim/config.toml`, then code defaults.

tmux integration:

- If the tmux window has exactly two panes, `Enter` sends directly to the other pane.
- If the tmux window has more than two panes, `Enter` opens a target pane picker. Use arrow keys to select a pane, then press `Enter` again to send.
- `BEST_INPUT_METHOD_TMUX_SEND=0` disables tmux send and falls back to clipboard copy.
- `BEST_INPUT_METHOD_TMUX_ENTER=1` sends an additional Enter key after the text.

## Evaluate

```bash
python -m best_input_method eval fixtures/composition_cases.jsonl
```

## Product Smoke

```bash
scripts/smoke-macos-product.sh
```

## macOS IME Development

```bash
scripts/build-macos-ime.sh
scripts/install-macos-ime.sh
```

After installing, open System Settings > Keyboard > Text Input and add Best Input.

## macOS Flow Bar Companion

The first macOS product path is a Typeless-like Flow Bar companion app, not a
system input source. It opens with a global shortcut, captures raw letters in a
floating overlay, shows decode/rewrite candidates, and pastes the selected text
back into the app that had focus.

Start the engine service in one terminal:

```bash
bim serve
```

Run the companion in another terminal:

```bash
cd macos/BestInputCompanion
swift build
.build/debug/BestInputCompanion
```

Grant Accessibility permission when macOS prompts for it. The companion uses
that permission to read the focused text field position, activate the original
app, and paste the selected candidate back with `Cmd+V`.

Default shortcut and keys:

- `Option+Space`: open the Flow Bar.
- Type raw letters in the Flow Bar.
- `Enter`: insert the top active candidate.
- `Cmd+Enter`: request rewrite candidates, or insert the top rewrite when rewrites already exist.
- `Tab`: switch between decode and rewrite candidate groups.
- `1`..`5`: insert the numbered candidate.
- `Esc`: cancel without changing the original field.

The overlay appears at the top when the focused field is in the lower half of
the screen, and at the bottom when the focused field is in the upper half.

Flow companion smoke:

```bash
scripts/run-flow-companion.sh
```

## DeepSeek V4 Flash

The LLM connector uses DeepSeek's OpenAI-compatible Chat Completions API.

```bash
export DEEPSEEK_API_KEY="..."
export DEEPSEEK_MODEL="deepseek-v4-flash"
export DEEPSEEK_BASE_URL="https://api.deepseek.com"
bim
```

`deepseek-v4-flash` is the default model. Thinking mode is disabled in requests because input-method reranking and rewrite do not need chain-of-thought reasoning.

## Rime Baseline

The prototype has a C++ `librime` bridge under `tools/rime_bridge`.

Build the bridge and fetch Rime data:

```bash
brew install librime
tools/rime_bridge/build.sh
tools/rime_bridge/fetch_rime_data.sh
```

Smoke test:

```bash
BEST_INPUT_METHOD_RIME_DEPLOY=1 \
BEST_INPUT_METHOD_RIME_SCHEMA=luna_pinyin_simp \
tools/rime_bridge/build/best-input-rime-bridge wozaixie
```

Expected shape:

```json
{"candidates":["我在写","我在些"]}
```

Enable it with:

```bash
export BEST_INPUT_METHOD_BASELINE="rime"
export BEST_INPUT_METHOD_RIME_COMMAND="$PWD/tools/rime_bridge/build/best-input-rime-bridge"
export BEST_INPUT_METHOD_RIME_SCHEMA="luna_pinyin_simp"
bim
```

If no bridge is configured or available, the app falls back to `MockBaselineAdapter` and shows that status in the TUI.

## Current Limitations

- Rime is connected through an external `librime` bridge process, not direct Python bindings yet.
- LLM calls are manual shortcuts, not automatic per-keystroke calls.
- The bilingual segmenter is still minimal and phrase-list based.
- Rewrite Mode returns candidates but does not replace text in a host application yet.

## License

Copyright 2026 Aaron Tian. Nerva Input is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attribution. Bundled dependencies and Rime dictionaries retain their own licenses.
