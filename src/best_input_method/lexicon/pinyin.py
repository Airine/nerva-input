"""Bounded spelling analysis shared by offline decoding and local recovery."""
from collections.abc import Iterator
from dataclasses import dataclass, replace
from string import ascii_lowercase


_SYLLABLES = frozenset("""
a ai an ang ao ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu ca cai can cang
cao ce cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan
chuang chui chun chuo ci cong cou cu cuan cui cun cuo da dai dan dang dao de dei deng di dia
dian diao die ding diu dong dou du duan dui dun duo e ei en eng er fa fan fang fei fen feng fo
fou fu ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo ha hai
han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo ji jia jian jiang jiao
jie jin jing jiong jiu ju juan jue jun ka kai kan kang kao ke kei ken keng kong kou ku kua kuai
kuan kuang kui kun kuo la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu
lo long lou lu luan lue lun luo lv ma mai man mang mao me mei men meng mi mian miao mie min
ming miu mo mou mu na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong
nou nu nuan nue nuo nv o ou pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou
pu qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun ran rang rao re ren reng ri
rong rou ru ruan rui run ruo sa sai san sang sao se sen seng sha shai shan shang shao she shen
sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo ta
tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo wa wai wan wang wei
wen weng wo wu xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun ya yan yang yao ye
yi yin ying yo yong you yu yuan yue yun za zai zan zang zao ze zei zen zeng zha zhai zhan zhang
zhao zhe zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu
zuan zui zun zuo
""".split())

# A small pronunciation prior breaks ties between equally close syllables
# (e.g. do -> dou, du, da). Rime still supplies all characters and ordering.
_COMMON = frozenset("""
nihao xiexie zaijian zhongwen pinyin shuru shurufa dacuo cuowu xiecuo
zenme shenme weishenme yigezi jintian mingtian pengyou dianhua zhongguo
haode keyi bixu yaoqiu yidian woai xihuan gongzuo diannao wangluo
""".split())
# A cheap edit to a known phrase is evidence in itself. Edits to arbitrary
# syllables need a separate intact phrase in the input, even in a long word.
_ANCHORS = _COMMON | frozenset("""
woshi woyao wozai biru woguyi ruguo zhege women xianzai yijing
""".split())
_SYLLABLE_LENGTH = max(map(len, _SYLLABLES))
MAX_PINYIN_LENGTH = 128
_MAX_LENGTH = max(map(len, _SYLLABLES | _COMMON))
_PREFIXES = {s[:i] for s in _SYLLABLES for i in range(1, len(s))}
_ROWS = ("qwertyuiop", "asdfghjkl", "zxcvbnm")
_KEYS = {key: (row, col + offset) for row, (keys, offset) in
         enumerate(zip(_ROWS, (0, 0.25, 0.75))) for col, key in enumerate(keys)}


def _edit_index() -> dict[str, tuple[int, str]]:
    # Precompute once, never cache user input. Indexing the misspelling lets
    # the decoder look up a short substring instead of probing Rime per key.
    result = {}
    for correct in sorted(_SYLLABLES | _COMMON):
        def record(typo: str, cost: int) -> None:
            if len(typo) < 2 or typo == correct:
                return
            rank = (cost if correct in _COMMON else cost + 5, correct)
            if typo not in result or rank < result[typo]:
                result[typo] = rank

        for i, ch in enumerate(correct):
            prefix, rest = correct[:i], correct[i + 1:]
            if rest:
                record(prefix + rest[0] + ch + rest[1:], 0)
            record(prefix + rest, 2)
            record(prefix + ch + ch + rest, 2)
            row, col = _KEYS[ch]
            for key in ascii_lowercase:
                y, x = _KEYS[key]
                if abs(x - col) <= 1 and abs(y - row) <= 1:
                    record(prefix + key + rest, 1)
                elif ch in "aeiou" and key in "aeiou":
                    record(prefix + key + rest, 3)
                elif correct in _COMMON:
                    # Only with strong surrounding evidence, allow a distant
                    # substitution or one stray key in a familiar word.
                    record(prefix + key + rest, 4)
                    record(prefix + key + ch + rest, 4)
    return result


_EDITS = _edit_index()


def has_anchor(word: str) -> bool:
    return any(phrase in word for phrase in _ANCHORS)


@dataclass(frozen=True)
class Spelling:
    syllables: tuple[str, ...] = ()
    max_syllables: int = 0
    edits: int = 0
    incomplete: bool = False

    @property
    def min_syllables(self) -> int:
        return len(self.syllables)

    def accepts(self, text: str) -> bool:
        return self.min_syllables <= len(text) <= self.max_syllables

    @property
    def compact(self) -> str:
        return "".join(self.syllables)

    def chunks(self, size: int = 5) -> Iterator[tuple[str, ...]]:
        for start in range(0, len(self.syllables), size):
            yield self.syllables[start:start + size]


def _split(word: str) -> Spelling:
    # Keep the shortest reading for probes, but count both extremes of every
    # legal segmentation. E.g. yue and yu e share the same input boundary.
    steps = [len(word) + 1] * (len(word) + 1)
    longest = [0] * len(steps)
    steps[0] = 0
    prev = [-1] * len(steps)
    partial = False
    for i in range(len(word)):
        if steps[i] > len(word):
            continue
        for j in range(i + 1, min(len(word), i + _SYLLABLE_LENGTH) + 1):
            if word[i:j] not in _SYLLABLES:
                continue
            longest[j] = max(longest[j], longest[i] + 1)
            if steps[i] + 1 < steps[j]:
                steps[j], prev[j] = steps[i] + 1, i
        if len(word) - i < _SYLLABLE_LENGTH and word[i:] in _PREFIXES:
            partial = True
    if prev[-1] < 0:
        return Spelling(incomplete=partial)
    parts = []
    end = len(word)
    while end:
        parts.append(word[prev[end]:end])
        end = prev[end]
    return Spelling(tuple(reversed(parts)), longest[-1])


def analyze(word: str, *, recovery: bool = False) -> Spelling:
    if len(word) > MAX_PINYIN_LENGTH or not word.isascii() or not word.isalpha() or not word.islower():
        return Spelling()
    exact = _split(word)
    if exact.syllables or len(word) < 5:
        return exact

    # One best path per boundary, never a product of spelling alternatives.
    # Allow a third error only for residuals with a long intact context.
    anchored = len(word) >= 10 and has_anchor(word)
    limit = 2 if len(word) >= 16 else 1
    if recovery and anchored and len(word) >= 24:
        limit = 3
    best = {0: (0, 0, "")}
    for i in range(len(word)):
        if i not in best:
            continue
        edits, score, prefix = best[i]
        for j in range(i + 1, min(len(word), i + _MAX_LENGTH + 1) + 1):
            chunk = word[i:j]
            if chunk in _SYLLABLES:
                candidate = (edits, score + (3 if len(chunk) == 1 else 1), prefix + chunk)
            elif edits < limit and (repair := _EDITS.get(chunk)):
                cost, fixed = repair
                if exact.incomplete and cost != 0:
                    continue  # Keep typing prefixes, except known swaps like yi ge iz.
                if cost > 3 and (not anchored or (cost == 4 and len(word) < 16)):
                    continue
                candidate = (edits + 1, score + cost, prefix + fixed)
            else:
                continue
            if j not in best or candidate < best[j]:
                best[j] = candidate
    if len(word) not in best:
        return exact
    edits, _, fixed = best[len(word)]
    spelling = _split(fixed)
    if spelling.min_syllables < 3 * edits - 1 or sum(len(s) == 1 for s in spelling.syllables) > 1:
        return exact
    return replace(spelling, edits=edits)
