from time import perf_counter

from best_input_method.baseline.base import BaselineAdapter, BaselineResult
from best_input_method.core.models import Candidate, Span, SpanKind


class MockBaselineAdapter(BaselineAdapter):
    _dictionary = {
        "wo": ["我"],
        "ni": ["你"],
        "hao": ["好"],
        "a": ["啊"],
        "bu": ["不"],
        "xiang": ["想", "像", "向"],
        "zai": ["在"],
        "xie": ["写", "些", "谢"],
        "kan": ["看"],
        "le": ["了"],
        "na": ["那"],
        "ge": ["个"],
        "pr": ["PR"],
        "nihao": ["你好"],
        "nihaoa": ["你好啊"],
        "buxiang": ["不想", "不像", "不向"],
        "wozaixie": ["我在写"],
        "wozaikan": ["我在看"],
        "wozaile": ["我在了"],
        "he": ["和"],
        "dan": ["但"],
        "doumorenzidongchufa": ["都默认自动触发"],
        "zidongchufa": ["自动触发"],
        "tiyan": ["体验"],
        "tiyangengzidong": ["体验更自动"],
        "gengzidong": ["更自动"],
        "huigengrongyidaraoyonghu": ["会更容易打扰用户"],
        "daraoyonghu": ["打扰用户"],
        "yegengfei": ["也更费"],
        "diyibanyouxianchangshi": ["第一版优先尝试"],
        "ruguo": ["如果"],
        "jieruchengbenyingxiang": ["接入成本影响"],
        "sudu": ["速度"],
        "keyixianzuo": ["可以先做"],
    }

    def decode_pinyin(self, raw: str) -> BaselineResult:
        start = perf_counter()
        normalized = raw.replace(" ", "").lower()
        text = self._dictionary.get(normalized, [normalized])[0]
        score = 10.0 if text != normalized else 0.0
        candidate = Candidate(
            text=text,
            spans=[
                Span(
                    raw=normalized,
                    start=0,
                    end=len(normalized),
                    kind=SpanKind.PINYIN,
                    candidates=[text],
                )
            ],
            score=score,
            score_parts={"baseline": score},
            source="baseline",
        )
        return BaselineResult(
            raw=raw,
            candidates=[candidate],
            latency_ms=(perf_counter() - start) * 1000,
        )
