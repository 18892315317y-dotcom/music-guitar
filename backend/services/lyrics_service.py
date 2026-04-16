import json
import logging
import re
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Optional

import httpx

from core.config import settings

logger = logging.getLogger(__name__)


@dataclass
class LyricsSelection:
    lyrics_text: Optional[str]
    source: str
    confidence: float
    candidates_count: int
    low_confidence_warning: bool = False
    candidate_anomaly_flag: bool = False
    warning_messages: list[str] | None = None


@dataclass
class LyricsCandidate:
    lyrics_text: str
    source: str
    strategy: str


@dataclass
class LyricsCandidateScore:
    candidate: LyricsCandidate
    total: float
    line_count_score: float
    avg_len_score: float
    agreement_score: float
    order_stability_score: float
    repetition_position_score: float
    line_consensus_score: float
    anomaly_penalty: float


def _normalize_lyrics_text(text: str) -> str:
    lines = [ln.strip() for ln in str(text or "").replace("\r\n", "\n").split("\n")]
    return "\n".join([ln for ln in lines if ln])


def _normalized_lines(text: str) -> list[str]:
    return [ln for ln in _normalize_lyrics_text(text).split("\n") if ln]


def _normalize_compare_text(text: str) -> str:
    compact = re.sub(r"\s+", "", str(text or ""))
    compact = compact.replace("…", "").replace("...", "")
    return re.sub(r"[，。！？；：、“”‘’（）()《》【】\\-—·,!?;:\"'\\[\\]{}]", "", compact)


def _extract_json_object(content: str) -> Optional[dict]:
    content = str(content or "").strip()
    if not content:
        return None
    try:
        obj = json.loads(content)
        return obj if isinstance(obj, dict) else None
    except json.JSONDecodeError:
        pass
    l = content.find("{")
    r = content.rfind("}")
    if l < 0 or r <= l:
        return None
    try:
        obj = json.loads(content[l : r + 1])
        return obj if isinstance(obj, dict) else None
    except json.JSONDecodeError:
        return None


def _anomaly_ratio(lines: list[str]) -> float:
    if not lines:
        return 1.0

    suspicious = 0
    for line in lines:
        normalized = _normalize_compare_text(line)
        if not normalized:
            suspicious += 1
            continue
        if "此处歌词不确定" in line or "作词" in line or "作曲" in line or "歌词" in line:
            suspicious += 1
            continue
        if len(normalized) <= 1:
            suspicious += 1
    return suspicious / max(len(lines), 1)


def _repetition_neighbors(lines: list[str]) -> dict[tuple[str, int], tuple[str, str]]:
    grouped: dict[str, list[int]] = {}
    for idx, line in enumerate(lines):
        grouped.setdefault(_normalize_compare_text(line), []).append(idx)

    out: dict[tuple[str, int], tuple[str, str]] = {}
    for key, indexes in grouped.items():
        for occ_idx, line_idx in enumerate(indexes):
            prev_line = _normalize_compare_text(lines[line_idx - 1]) if line_idx > 0 else ""
            next_line = (
                _normalize_compare_text(lines[line_idx + 1]) if line_idx + 1 < len(lines) else ""
            )
            out[(key, occ_idx)] = (prev_line, next_line)
    return out


async def _fetch_candidates_by_strategy(
    song_name: str,
    artist: Optional[str],
    strategy_name: str,
    strategy_hint: str,
) -> list[LyricsCandidate]:
    """借助模型联网检索，返回候选歌词文本集合。"""
    if not settings.DASHSCOPE_API_KEY:
        return []

    url = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.DASHSCOPE_API_KEY}",
        "Content-Type": "application/json",
    }
    artist_info = f"（歌手：{artist}）" if artist else ""
    prompt = f"""
你是歌词检索助手。请联网检索歌曲《{song_name}》{artist_info}的中文歌词，按要求返回 JSON。

策略：{strategy_name}
补充提示：{strategy_hint}

必须输出 JSON 对象，不要 Markdown，不要解释：
{{
  "candidates": [
    {{"lyrics_text":"完整歌词（分行）", "source":"来源简述"}}
  ]
}}

要求：
1) 至少给 2 组候选，最多 4 组。
2) lyrics_text 必须是可读分行歌词，不要和弦标记。
3) 只输出 JSON。
"""
    payload = {
        "model": "qwen3.6-plus-2026-04-02",
        "messages": [
            {"role": "system", "content": "你是严谨的歌词检索助手，只输出 JSON。"},
            {"role": "user", "content": prompt},
        ],
        "max_tokens": 3200,
        "temperature": 0.2,
        "enable_search": True,
        "enable_thinking": False,
    }
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(url, headers=headers, json=payload, timeout=50.0)
            response.raise_for_status()
            data = response.json()
    except Exception as e:
        logger.warning("歌词候选检索失败(%s): %s", strategy_name, e)
        return []

    content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
    obj = _extract_json_object(content)
    if not obj:
        return []
    items = obj.get("candidates")
    if not isinstance(items, list):
        return []

    out: list[LyricsCandidate] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        lyric = _normalize_lyrics_text(item.get("lyrics_text", ""))
        source = str(item.get("source", "") or strategy_name).strip() or strategy_name
        if lyric:
            out.append(
                LyricsCandidate(
                    lyrics_text=lyric,
                    source=source,
                    strategy=strategy_name,
                )
            )
    return out


def _score_lyrics_candidate(
    candidate: LyricsCandidate,
    all_candidates: list[LyricsCandidate],
) -> LyricsCandidateScore:
    """GRPO-like 多维评分：结构质量、候选一致性、顺序稳定与重复句位置。"""
    lines = _normalized_lines(candidate.lyrics_text)
    char_count = sum(len(ln) for ln in lines)
    if not lines or char_count < 20:
        return LyricsCandidateScore(
            candidate=candidate,
            total=0.0,
            line_count_score=0.0,
            avg_len_score=0.0,
            agreement_score=0.0,
            order_stability_score=0.0,
            repetition_position_score=0.0,
            line_consensus_score=0.0,
            anomaly_penalty=1.0,
        )

    line_count = len(lines)
    avg_len = char_count / max(line_count, 1)
    line_count_score = max(0.0, 1.0 - abs(line_count - 20) / 35)
    avg_len_score = max(0.0, 1.0 - abs(avg_len - 10) / 9)

    sims: list[float] = []
    order_scores: list[float] = []
    line_consensus_hits = 0.0
    current_repetitions = _repetition_neighbors(lines)
    repetition_scores: list[float] = []
    first_lines = [_normalize_compare_text(line) for line in lines[:5]]
    last_lines = [_normalize_compare_text(line) for line in lines[-5:]]
    tracked_lines = [line for line in first_lines + last_lines if line]

    for other in all_candidates:
        if other.lyrics_text == candidate.lyrics_text:
            continue
        other_lines = _normalized_lines(other.lyrics_text)
        other_norm = [_normalize_compare_text(line) for line in other_lines]
        sims.append(SequenceMatcher(None, candidate.lyrics_text, other.lyrics_text).ratio())

        other_lookup = set(other_norm)
        line_consensus_hits += sum(1 for line in tracked_lines if line in other_lookup)

        compare_head = other_norm[: len(first_lines)]
        compare_tail = other_norm[-len(last_lines) :] if last_lines else []
        head_hits = sum(1 for left, right in zip(first_lines, compare_head) if left and left == right)
        tail_hits = sum(1 for left, right in zip(last_lines, compare_tail) if left and left == right)
        total_slots = max(len(first_lines) + len(last_lines), 1)
        order_scores.append((head_hits + tail_hits) / total_slots)

        other_repetitions = _repetition_neighbors(other_lines)
        local_rep_scores: list[float] = []
        for repetition_key, neighbors in current_repetitions.items():
            if repetition_key not in other_repetitions:
                continue
            local_rep_scores.append(1.0 if neighbors == other_repetitions[repetition_key] else 0.5)
        if local_rep_scores:
            repetition_scores.append(sum(local_rep_scores) / len(local_rep_scores))

    agreement_score = (sum(sims) / len(sims)) if sims else 0.0
    order_stability_score = (sum(order_scores) / len(order_scores)) if order_scores else 0.0
    repetition_position_score = (
        sum(repetition_scores) / len(repetition_scores) if repetition_scores else 0.8
    )
    line_consensus_score = line_consensus_hits / max(len(tracked_lines) * max(len(all_candidates) - 1, 1), 1)
    anomaly_penalty = min(1.0, _anomaly_ratio(lines) * 1.5)

    total = (
        0.22 * line_count_score
        + 0.14 * avg_len_score
        + 0.24 * agreement_score
        + 0.18 * order_stability_score
        + 0.12 * repetition_position_score
        + 0.10 * line_consensus_score
        - 0.25 * anomaly_penalty
    )
    total = max(0.0, min(1.0, total))
    return LyricsCandidateScore(
        candidate=candidate,
        total=total,
        line_count_score=line_count_score,
        avg_len_score=avg_len_score,
        agreement_score=agreement_score,
        order_stability_score=order_stability_score,
        repetition_position_score=repetition_position_score,
        line_consensus_score=line_consensus_score,
        anomaly_penalty=anomaly_penalty,
    )


async def select_best_lyrics(
    song_name: str,
    artist: Optional[str] = None,
) -> LyricsSelection:
    """多候选歌词重排：返回最优歌词文本（若失败则 lyrics_text=None）。"""
    strategy_a = _fetch_candidates_by_strategy(
        song_name=song_name,
        artist=artist,
        strategy_name="title-artist-exact",
        strategy_hint="优先精确匹配歌名+歌手版本",
    )
    strategy_b = _fetch_candidates_by_strategy(
        song_name=song_name,
        artist=artist,
        strategy_name="chorus-structure",
        strategy_hint="优先包含主歌/副歌重复结构的完整版本",
    )
    cands_a, cands_b = await strategy_a, await strategy_b
    merged = cands_a + cands_b

    seen: set[str] = set()
    unique: list[LyricsCandidate] = []
    for cand in merged:
        key = cand.lyrics_text.strip()
        if not key or key in seen:
            continue
        seen.add(key)
        unique.append(cand)

    if not unique:
        return LyricsSelection(
            lyrics_text=None,
            source="none",
            confidence=0.0,
            candidates_count=0,
            low_confidence_warning=True,
            candidate_anomaly_flag=True,
            warning_messages=["未检索到可用歌词候选。"],
        )

    scored = [_score_lyrics_candidate(cand, unique) for cand in unique]
    scored.sort(key=lambda item: item.total, reverse=True)
    best_score = scored[0]
    runner_up = scored[1] if len(scored) > 1 else None
    confidence = max(0.0, min(1.0, float(best_score.total)))
    score_margin = best_score.total - (runner_up.total if runner_up else 0.0)
    low_confidence_warning = (
        best_score.total < 0.60 or score_margin < 0.08 or best_score.line_consensus_score < 0.55
    )
    candidate_anomaly_flag = (
        best_score.anomaly_penalty > 0.20 or best_score.order_stability_score < 0.45
    )
    warnings: list[str] = []
    if low_confidence_warning:
        warnings.append("歌词候选置信度较低，建议人工核对。")
    if candidate_anomaly_flag:
        warnings.append("歌词候选存在顺序或结构异常风险。")

    logger.info(
        "歌词评分: source=%s total=%.3f agreement=%.3f order=%.3f repeat=%.3f consensus=%.3f anomaly=%.3f margin=%.3f",
        best_score.candidate.source,
        best_score.total,
        best_score.agreement_score,
        best_score.order_stability_score,
        best_score.repetition_position_score,
        best_score.line_consensus_score,
        best_score.anomaly_penalty,
        score_margin,
    )
    return LyricsSelection(
        lyrics_text=best_score.candidate.lyrics_text,
        source=f"ranked-online-candidates:{best_score.candidate.source}",
        confidence=confidence,
        candidates_count=len(unique),
        low_confidence_warning=low_confidence_warning,
        candidate_anomaly_flag=candidate_anomaly_flag,
        warning_messages=warnings or None,
    )

