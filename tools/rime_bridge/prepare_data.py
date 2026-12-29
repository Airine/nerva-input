"""Stage pinned schema sources and attribution, without copying user Rime data."""

import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parent
COMPONENTS = {
    "rime-prelude": "f84155789a78912f7b7dada7549618a7146345b7",
    "rime-essay": "231c194e114d0cdd33cb8efb436d31faac55b8bc",
    "rime-luna-pinyin": "f37b542c8cc41e79682e5e3040154ce6e3f17ff8",
}


# Luna already includes gn/ng, iou/iu, uei/ui, uen/un and abbreviation.
# Keep the supplemental spellings lower priority than exact syllables.
SIMP_PATCH = """patch:
  translator/dictionary: nerva_pinyin
  speller/algebra/+:
    - derive/([aeiou])ng$/$1mg/correction
    - derive/^([zcs])h/$1/correction
    - derive/^([zcs])([^h])/$1h$2/correction
"""


def fetch(name: str, revision: str, work: Path, output: Path) -> None:
    def git(*args: str) -> bytes:
        return subprocess.check_output(["git", "-C", str(work), *args], timeout=120)

    url = f"https://github.com/rime/{name}.git"
    git("init", "--quiet")
    git("fetch", "--no-tags", "--quiet", "--depth=1", url, revision)
    if git("rev-parse", "FETCH_HEAD").decode().strip() != revision:
        raise ValueError(f"Unexpected revision for {name}")

    names = git("ls-tree", "--name-only", revision).decode().splitlines()
    notice = output / "licenses" / name
    notice.mkdir(parents=True)
    (notice / "SOURCE").write_text(f"{url}\n{revision}\n", encoding="utf-8")
    for filename in names:
        if filename.endswith(".yaml") or filename == "essay.txt":
            target = output / filename
        elif filename in {"LICENSE", "AUTHORS", "COPYING", "README.md"}:
            target = notice / filename
        else:
            continue
        target.write_bytes(git("show", f"{revision}:{filename}"))
    if not any((notice / filename).exists() for filename in ("LICENSE", "COPYING")):
        raise ValueError(f"Missing license for {name}")


def prepare(output: Path) -> None:
    if output.exists():
        raise SystemExit(f"{output} already exists. Move it aside before refreshing.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent, prefix=".rime-data-tmp-") as tmp:
        staging = Path(tmp) / "data"
        staging.mkdir()
        for name, revision in COMPONENTS.items():
            work = Path(tmp) / name
            work.mkdir()
            fetch(name, revision, work, staging)
        shutil.copyfile(ROOT / "nerva_pinyin.dict.yaml", staging / "nerva_pinyin.dict.yaml")
        (staging / "default.custom.yaml").write_text(
            "patch:\n  schema_list:\n    - schema: luna_pinyin_simp\n    - schema: luna_pinyin\n"
        )
        (staging / "luna_pinyin_simp.custom.yaml").write_text(
            SIMP_PATCH, encoding="utf-8"
        )
        staging.rename(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "rime-data")
    args = parser.parse_args()
    prepare(args.output)
    print(args.output)
