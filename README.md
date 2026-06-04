# Best Input Method

TUI prototype for a bilingual Chinese-English input method experiment.

## Run

```bash
python -m pip install -e ".[dev]"
python -m best_input_method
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
- `Alt+1`..`Alt+9`: accept the numbered rewrite candidate, or the numbered local candidate when no rewrite is active.
- `Ctrl+Q`: quit.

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

## macOS Companion Development

```bash
cd macos/BestInputCompanion
swift build
.build/debug/BestInputCompanion
```

## DeepSeek V4 Flash

The LLM connector uses DeepSeek's OpenAI-compatible Chat Completions API.

```bash
export DEEPSEEK_API_KEY="..."
export DEEPSEEK_MODEL="deepseek-v4-flash"
export DEEPSEEK_BASE_URL="https://api.deepseek.com"
python -m best_input_method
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
python -m best_input_method
```

If no bridge is configured or available, the app falls back to `MockBaselineAdapter` and shows that status in the TUI.

## Current Limitations

- Rime is connected through an external `librime` bridge process, not direct Python bindings yet.
- LLM calls are manual shortcuts, not automatic per-keystroke calls.
- The bilingual segmenter is still minimal and phrase-list based.
- Rewrite Mode returns candidates but does not replace text in a host application yet.
