import json
import logging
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


def _normalize_lyrics_text(text: str) -> str:
    lines = [ln.strip() for ln in str(text or "").replace("\r\n", "\n").split("\n")]
    return "\n".join([ln for ln in lines if ln])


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


async def _fetch_candidates_by_strategy(
    song_name: str,
    artist: Optional[str],
    strategy_name: str,
    strategy_hint: str,
) -> list[str]:
    """
    借助模型联网检索，返回候选歌词文本集合。
    """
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
        "model": "qwen3.5-plus",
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

    content = (
        data.get("choices", [{}])[0]
        .get("message", {})
        .get("content", "")
    )
    obj = _extract_json_object(content)
    if not obj:
        return []
    items = obj.get("candidates")
    if not isinstance(items, list):
        return []

    out: list[str] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        lyric = _normalize_lyrics_text(item.get("lyrics_text", ""))
        if lyric:
            out.append(lyric)
    return out


def _score_lyrics_candidate(candidate: str, all_candidates: list[str]) -> float:
    """
    GRPO 思路简化版：来源候选打分，融合结构质量 + 候选一致性。
    """
    lines = [ln for ln in candidate.split("\n") if ln.strip()]
    char_count = sum(len(ln) for ln in lines)
    if not lines or char_count < 20:
        return 0.0

    # 结构分：行数和平均长度落在常见中文流行歌词区间
    line_count = len(lines)
    avg_len = char_count / max(line_count, 1)
    line_count_score = max(0.0, 1.0 - abs(line_count - 20) / 35)
    avg_len_score = max(0.0, 1.0 - abs(avg_len - 10) / 9)

    # 一致性分：与其余候选的相似度均值（避免单次幻觉漂移）
    sims: list[float] = []
    for other in all_candidates:
        if other == candidate:
            continue
        sims.append(SequenceMatcher(None, candidate, other).ratio())
    agreement_score = (sum(sims) / len(sims)) if sims else 0.0

    return 0.35 * line_count_score + 0.25 * avg_len_score + 0.40 * agreement_score


async def select_best_lyrics(
    song_name: str,
    artist: Optional[str] = None,
) -> LyricsSelection:
    """
    多候选歌词重排：返回最优歌词文本（若失败则 lyrics_text=None）。
    """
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

    # 去重
    seen: set[str] = set()
    unique: list[str] = []
    for cand in merged:
        key = cand.strip()
        if not key or key in seen:
            continue
        seen.add(key)
        unique.append(key)

    if not unique:
        return LyricsSelection(
            lyrics_text=None,
            source="none",
            confidence=0.0,
            candidates_count=0,
        )

    scored = [(cand, _score_lyrics_candidate(cand, unique)) for cand in unique]
    scored.sort(key=lambda x: x[1], reverse=True)
    best_lyrics, best_score = scored[0]
    confidence = max(0.0, min(1.0, float(best_score)))
    return LyricsSelection(
        lyrics_text=best_lyrics,
        source="ranked-online-candidates",
        confidence=confidence,
        candidates_count=len(unique),
    )

