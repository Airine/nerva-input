# Rime Bridge

`best-input-rime-bridge` is a tiny command-line adapter around `librime`.

It accepts raw pinyin and prints JSON:

```bash
best-input-rime-bridge wozaixie
```

```json
{"candidates":["我在写","我在些"]}
```

## Build

```bash
brew install librime
tools/rime_bridge/build.sh
```

## Data

The bridge needs Rime schema data. It looks for data in this order:

- `BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR`
- `RIME_SHARED_DATA_DIR`
- `tools/rime_bridge/rime-data`
- common Squirrel/Homebrew locations

If data is not found, set:

```bash
export BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR="/path/to/rime-data"
```

For the prototype, fetch official Rime data with:

```bash
tools/rime_bridge/fetch_rime_data.sh
```

This downloads:

- `rime-prelude`
- `rime-essay`
- `rime-luna-pinyin`

The generated `tools/rime_bridge/rime-data` directory is ignored by git.

The user data dir defaults to:

```text
~/Library/Application Support/best-input-method/rime
```

Override it with:

```bash
export BEST_INPUT_METHOD_RIME_USER_DATA_DIR="/path/to/user-data"
```

## App Wiring

```bash
export BEST_INPUT_METHOD_BASELINE="rime"
export BEST_INPUT_METHOD_RIME_COMMAND="$PWD/tools/rime_bridge/build/best-input-rime-bridge"
export BEST_INPUT_METHOD_RIME_SCHEMA="luna_pinyin_simp"
python -m best_input_method
```

First-run deployment:

```bash
BEST_INPUT_METHOD_RIME_DEPLOY=1 \
BEST_INPUT_METHOD_RIME_SCHEMA=luna_pinyin_simp \
tools/rime_bridge/build/best-input-rime-bridge wozaixie
```
