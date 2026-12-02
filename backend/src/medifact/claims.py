"""Conservative rule candidates, not MeSH extraction or a factuality judgment."""

import re
from dataclasses import dataclass

EXTRACTOR_VERSION = "medical-relation-rules-v1"
MEDICAL = re.compile(
    "건강|질환|질병|치료|예방|증상|환자|의료|영양|섭취|복용|면역|염증|혈압|혈당|콜레스테롤|"
    "체중|비만|다이어트|수면|피로|관절|골다공|당뇨|고혈압|심장|위장|피부|모발|"
    "비타민|오메가|프로바이오틱|유산균|백신"
)
RELATION = re.compile(
    "낮춘|낮추|낮아|감소|줄인|줄여|줄이|높인|높이|높아|증가|늘린|예방|개선|완화|억제|"
    "유발|악화|도움|효과|효능|위험|치료|완치|권장|필요|중요"
)
EXCLUDED = re.compile(r"[\"“”'‘’]|기자|@|http|www\.|010-|문의|출시|판매|가격|원\)|㈜|주식회사")
ATTRIBUTED = re.compile(
    r"(평가|설명|전망|계획|입장|방침|분석|관측|목표)(이|으로)?다\.?$|"
    "밝혔다|말했다|전했다|강조했다|덧붙였다|설명했다|소개했다"
)
BOUNDARY = re.compile(r"(?<=[.!?다])\s+")


@dataclass(frozen=True)
class Candidate:
    text: str
    source_sentence: str
    source_span: tuple[int, int]


def validate_candidates(text: str, candidates: list[Candidate]) -> list[Candidate]:
    if not isinstance(candidates, list) or len(candidates) > 3:
        raise ValueError("Invalid candidate count")
    seen = set()
    for candidate in candidates:
        if not isinstance(candidate, Candidate):
            raise ValueError("Invalid candidate type")
        start, end = candidate.source_span
        if (
            type(start) is not int
            or type(end) is not int
            or not 0 <= start < end <= len(text)
            or text[start:end] != candidate.source_sentence
            or not isinstance(candidate.text, str)
            or not candidate.text.strip()
            or len(candidate.text) > 500
            or candidate.source_span in seen
        ):
            raise ValueError("Candidate does not match the input snapshot")
        candidate.text.encode("utf-8")
        seen.add(candidate.source_span)
    return candidates


def extract_claims(text: str) -> list[Candidate]:
    candidates = []
    start = 0
    # Locate boundaries in the original text; never search for a repeated sentence later.
    boundaries = [(match.start(), match.end()) for match in BOUNDARY.finditer(text)]
    for end, following in [*boundaries, (len(text), len(text))]:
        raw = text[start:end]
        trimmed_start = start + len(raw) - len(raw.lstrip())
        sentence = raw.strip()
        start = following
        length = len(re.sub(r"\s+", " ", sentence))
        if (
            15 <= length <= 120
            and len(sentence) <= 500
            and MEDICAL.search(sentence)
            and RELATION.search(sentence)
            and not EXCLUDED.search(sentence)
            and not ATTRIBUTED.search(sentence)
        ):
            candidates.append(
                Candidate(sentence, sentence, (trimmed_start, trimmed_start + len(sentence)))
            )
            if len(candidates) == 3:
                break
    return validate_candidates(text, candidates)
