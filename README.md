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
wozaixiecodereview
wozaixie pull request
```

Key bindings:

- `Ctrl+L`: rerank current candidates with DeepSeek.
- `Ctrl+R`: explicitly rewrite the current top candidate with DeepSeek.
- `Ctrl+Q`: quit.

## Evaluate

```bash
python -m best_input_method eval fixtures/composition_cases.jsonl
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

The prototype has a configurable Rime bridge adapter. It expects a command that accepts the raw pinyin as its first argument and prints either:

```json
{"candidates":["我在写","我在些"]}
```

or one candidate per line.

Enable it with:

```bash
export BEST_INPUT_METHOD_BASELINE="rime"
export BEST_INPUT_METHOD_RIME_COMMAND="/path/to/rime-bridge"
python -m best_input_method
```

If no bridge is configured or available, the app falls back to `MockBaselineAdapter` and shows that status in the TUI.

## Current Limitations

- Rime is connected through an external bridge contract, not direct librime bindings yet.
- LLM calls are manual shortcuts, not automatic per-keystroke calls.
- The bilingual segmenter is still minimal and phrase-list based.
- Rewrite Mode returns candidates but does not replace text in a host application yet.
