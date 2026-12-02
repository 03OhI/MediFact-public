import pytest

from medifact.claims import Candidate, extract_claims, validate_candidates


def test_candidates_preserve_whitespace_unicode_and_repeated_occurrences():
    sentence = "규칙적인  운동은\n혈압 개선에 도움을 줄 수 있다."
    text = "🙂 건강 소식입니다.  " + sentence + "\n\t" + sentence
    claims = extract_claims(text)
    assert len(claims) == 2
    assert claims[0].source_span != claims[1].source_span
    for candidate in claims:
        start, end = candidate.source_span
        assert text[start:end] == candidate.source_sentence == sentence
        assert candidate.text == sentence
    assert validate_candidates(text, claims) == claims


def test_caps_three_candidates_in_source_order():
    sentences = [f"매일 {i}분 운동은 혈압 개선에 도움을 줄 수 있다." for i in range(1, 6)]
    assert [c.text for c in extract_claims(" ".join(sentences))] == sentences[:3]


@pytest.mark.parametrize(
    "text",
    [
        "오늘은 도서관에서 책을 읽고 친구와 이야기를 나누었다.",
        "혈압 개선에 도움을 주는 신제품을 판매합니다.",
        '연구자는 "운동이 혈압 개선에 도움을 준다"고 말했다.',
        "운동은 혈압 개선에 도움을 준다고 설명했다.",
        "혈압 개선 효과",
        "가" * 130 + " 혈압 개선에 도움을 준다.",
    ],
)
def test_no_candidates_is_a_valid_empty_result(text):
    assert extract_claims(text) == []


@pytest.mark.parametrize(
    "candidate",
    [
        Candidate("주장", "없는 원문", (0, 3)),
        Candidate("주장", "본문", (-1, 2)),
        Candidate("주장", "본문", (0, 200)),
        Candidate("", "본문", (0, 2)),
    ],
)
def test_invalid_candidate_cannot_be_published(candidate):
    with pytest.raises(ValueError):
        validate_candidates("본문", [candidate])


def test_duplicate_span_and_excess_candidates_are_rejected():
    candidate = Candidate("본문", "본문", (0, 2))
    for candidates in ([candidate, candidate], [candidate] * 4):
        with pytest.raises(ValueError):
            validate_candidates("본문", candidates)
