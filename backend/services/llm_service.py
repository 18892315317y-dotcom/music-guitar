import json
import logging
from typing import Optional

import httpx
from pydantic import ValidationError

from core.config import settings
from schemas.dashscope_completion import DashScopeChatCompletion
from schemas.chord_req import ChordLine, ChordPosition

logger = logging.getLogger(__name__)

# 常见两字弱起头：首字多为轻读，首和弦在弹唱上常落在第二字（与括号紧贴首字的排版习惯不同）。
# 弱起检测前剥离的前导空白（含全角空格、BOM）
_LEADING_STRIP_CHARS: str = " \t\n\r\u3000\u00a0\ufeff"

_PICKUP_TWO_CHAR_HEADS: frozenset[str] = frozenset(
    {
        "让我",
        "和你",
        "把你",
        "给他",
        "给她",
        "将我",
        "让你",
        "陪我",
        "为我",
        "叫我",
        "说要",
    }
)


def _chord_symbols_in_singing_order(line: ChordLine) -> tuple[str, ...]:
    """与具体 char_index 无关，只比较和弦符号是否一致（按演唱阅读顺序）。"""
    return tuple(c.symbol for c in sorted(line.chords, key=lambda x: (x.char_index, x.symbol)))


def _parse_bracket_text_to_lines(text: str) -> list[ChordLine]:
    """
    将 v1 文本格式（[C]歌词）转换为 v2 结构化行。

    NOTE: 这是兼容兜底解析，主流程仍优先使用模型直接返回的结构化 JSON。
    """
    lines: list[ChordLine] = []
    chord_regex = r"\[([A-Za-z0-9#/]+)\]"
    import re

    for raw_line in text.splitlines():
        line = raw_line.rstrip("\r")
        if not line.strip():
            lines.append(ChordLine(lyric="", chords=[]))
            continue

        lyric_parts: list[str] = []
        events: list[ChordPosition] = []
        cursor = 0
        char_index = 0
        pending_symbols: list[str] = []

        for match in re.finditer(chord_regex, line):
            chunk = line[cursor : match.start()]
            if chunk:
                lyric_parts.append(chunk)
                char_index += len(chunk)
            pending_symbols.append(match.group(1))
            cursor = match.end()

            # 若后续立刻接歌词，当前 pending 会锚定到歌词起始字符
            # 若后续仍是和弦，继续累积为同一锚点
            next_is_chord = bool(re.match(chord_regex, line[cursor:]))
            if not next_is_chord and pending_symbols:
                for symbol in pending_symbols:
                    events.append(ChordPosition(symbol=symbol, char_index=char_index))
                pending_symbols = []

        tail = line[cursor:]
        if tail:
            lyric_parts.append(tail)
            # 如果直到行尾都还是连续和弦，锚到行尾（前奏纯和弦行时为 0）
            if pending_symbols:
                for symbol in pending_symbols:
                    events.append(ChordPosition(symbol=symbol, char_index=char_index))
                pending_symbols = []

        lyric_text = "".join(lyric_parts)
        if pending_symbols:
            for symbol in pending_symbols:
                events.append(ChordPosition(symbol=symbol, char_index=len(lyric_text)))

        lines.append(ChordLine(lyric=lyric_text, chords=events))

    return lines


def _bracket_line_from_structured(line: ChordLine) -> str:
    """由结构化行生成 v1 括号谱一行（用于缺失 raw_text 时的兜底）。"""
    lyric = line.lyric or ""
    if not lyric:
        return "".join(
            f"[{c.symbol}]"
            for c in sorted(line.chords, key=lambda x: (x.char_index, x.symbol))
        )

    by_index: dict[int, list[str]] = {}
    for c in line.chords:
        by_index.setdefault(c.char_index, []).append(c.symbol)

    parts: list[str] = []
    for i, ch in enumerate(lyric):
        for sym in by_index.get(i, []):
            parts.append(f"[{sym}]")
        parts.append(ch)
    for sym in by_index.get(len(lyric), []):
        parts.append(f"[{sym}]")
    return "".join(parts)


def _lyric_head_for_pickup(lyric: str) -> str:
    """去掉行首空白后再取前两字，避免因空格导致弱起表匹配失败。"""
    stripped = lyric.lstrip(_LEADING_STRIP_CHARS)
    if len(stripped) < 2:
        return ""
    return stripped[:2]


def _bump_pickup_chord_indices(line: ChordLine) -> ChordLine:
    """
    弱起两字头：把仍锚在首字 (0) 的和弦挪到第二字 (1)，符合常见中文弹唱重音。
    """
    lyric = line.lyric or ""
    if len(lyric) < 2 or not line.chords:
        return line
    head2 = _lyric_head_for_pickup(lyric)
    if head2 not in _PICKUP_TWO_CHAR_HEADS:
        return line
    if not any(c.char_index == 0 for c in line.chords):
        return line
    new_chords: list[ChordPosition] = []
    for c in line.chords:
        if c.char_index == 0:
            new_chords.append(
                ChordPosition(symbol=c.symbol, char_index=1, beat=c.beat),
            )
        else:
            new_chords.append(c)
    return ChordLine(lyric=line.lyric, section=line.section, chords=new_chords)


def _finalize_line_anchors(lines: list[ChordLine]) -> list[ChordLine]:
    """统一后处理：弱起纠偏 + 索引边界收敛。"""
    out: list[ChordLine] = []
    for line in lines:
        adjusted = _bump_pickup_chord_indices(line)
        lyric_len = len(adjusted.lyric or "")
        fixed_chords: list[ChordPosition] = []
        for c in adjusted.chords:
            idx = max(0, min(int(c.char_index), lyric_len))
            fixed_chords.append(
                ChordPosition(symbol=c.symbol, char_index=idx, beat=c.beat),
            )
        out.append(
            ChordLine(
                lyric=adjusted.lyric,
                section=adjusted.section,
                chords=fixed_chords,
            ),
        )
    return out


def _reconcile_lines_with_raw_text(lines: list[ChordLine], raw_text: str) -> list[ChordLine]:
    """
    raw_text 与 lines 对齐校验：主要用于 raw 比结构化行**更完整**时的补缺。

    NOTE：
    - 括号谱解析会把 [C]让我… 锚在字「让」；符号序列一致时保留模型的 char_index。
    - **禁止**用 raw 解析行替换模型行，当 raw 侧和弦**更少**时（模型常把多和弦写在 lines，
      raw_text 却一行只给一个和弦），否则会出现「每句只剩一个和弦」的回退。
    """
    if not raw_text or not raw_text.strip():
        return lines

    parsed = _parse_bracket_text_to_lines(raw_text)
    if len(parsed) != len(lines):
        logger.info(
            "raw_text 行数与 lines 不一致，跳过纠偏: lines=%s raw=%s",
            len(lines),
            len(parsed),
        )
        return lines

    merged: list[ChordLine] = []
    for model_line, ref_line in zip(lines, parsed):
        if model_line.lyric != ref_line.lyric:
            merged.append(model_line)
            continue
        if _chord_symbols_in_singing_order(model_line) == _chord_symbols_in_singing_order(
            ref_line,
        ):
            merged.append(model_line)
            continue
        if len(ref_line.chords) < len(model_line.chords):
            logger.info(
                "raw 和弦少于 lines，保留模型行: lyric_head=%r model_n=%s ref_n=%s",
                (model_line.lyric or "")[:16],
                len(model_line.chords),
                len(ref_line.chords),
            )
            merged.append(model_line)
            continue
        if len(ref_line.chords) > len(model_line.chords):
            merged.append(
                ChordLine(
                    lyric=model_line.lyric,
                    section=model_line.section,
                    chords=ref_line.chords,
                ),
            )
            continue
        # 同长度但符号序不一致：优先保留结构化 lines，避免简写 raw 与 JSON 轻微不一致时整体替换
        merged.append(model_line)
    return merged


def _extract_json_block(content: str) -> Optional[dict]:
    """
    尝试从模型输出中提取 JSON 对象。
    """
    content = content.strip()
    if not content:
        return None
    try:
        parsed = json.loads(content)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        pass

    start = content.find("{")
    end = content.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        parsed = json.loads(content[start : end + 1])
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def _normalize_lyric_line(line: str) -> str:
    return str(line or "").strip()


def _normalize_lyrics_block(text: str) -> list[str]:
    return [
        _normalize_lyric_line(ln)
        for ln in str(text or "").replace("\r\n", "\n").split("\n")
        if _normalize_lyric_line(ln)
    ]


def _normalize_lyric_compare_key(line: str) -> str:
    base = _normalize_lyric_line(line)
    return "".join(
        ch for ch in base if ch not in " ，。！？；：、“”‘’（）()《》【】\t"
    )


def _pick_best_matching_line(
    lyric: str,
    current_idx: int,
    candidates: list[tuple[int, ChordLine, str]],
) -> Optional[ChordLine]:
    target_key = _normalize_lyric_compare_key(lyric)
    if not target_key:
        return None

    exact_matches = [
        (idx, line)
        for idx, line, line_key in candidates
        if line_key and line_key == target_key
    ]
    if exact_matches:
        exact_matches.sort(key=lambda item: abs(item[0] - current_idx))
        return exact_matches[0][1]

    fuzzy_matches = []
    for idx, line, line_key in candidates:
        if not line_key:
            continue
        ratio = SequenceMatcher(None, target_key, line_key).ratio()
        if ratio >= 0.82:
            fuzzy_matches.append((ratio, abs(idx - current_idx), line))
    if fuzzy_matches:
        fuzzy_matches.sort(key=lambda item: (-item[0], item[1]))
        return fuzzy_matches[0][2]
    return None


def _enforce_locked_lyrics(
    lines: list[ChordLine],
    locked_lyrics_text: str,
) -> tuple[list[ChordLine], list[int], bool]:
    """
    锁定歌词强约束：优先按歌词内容重绑和弦行，避免模型行序错位时仅按索引覆盖。
    返回 (修复后的 lines, 不一致行号(1-based), 是否发生顺序修正)。
    """
    locked_lines = _normalize_lyrics_block(locked_lyrics_text)
    if not locked_lines:
        return lines, [], False

    fixed: list[ChordLine] = []
    mismatch_lines: list[int] = []
    order_corrected = False
    remaining: list[tuple[int, ChordLine, str]] = [
        (idx, line, _normalize_lyric_compare_key(line.lyric))
        for idx, line in enumerate(lines)
    ]
    for idx, lyric in enumerate(locked_lines):
        model_line = _pick_best_matching_line(lyric, idx, remaining)
        if model_line is None and idx < len(lines):
            model_line = lines[idx]
        model_lyric = _normalize_lyric_line(model_line.lyric) if model_line else ""
        if model_lyric != lyric:
            mismatch_lines.append(idx + 1)
        if model_line is not None:
            chosen_key = _normalize_lyric_compare_key(model_line.lyric)
            remaining = [
                item
                for item in remaining
                if not (item[1] is model_line and item[2] == chosen_key)
            ]
            original_idx = next(
                (source_idx for source_idx, source_line in enumerate(lines) if source_line is model_line),
                idx,
            )
            if original_idx != idx:
                order_corrected = True
        fixed.append(
            ChordLine(
                section=(model_line.section if model_line else None),
                lyric=lyric,
                chords=(model_line.chords if model_line else []),
            ),
        )
    return fixed, mismatch_lines, order_corrected


def _parse_song_meta(payload_obj: dict) -> tuple[Optional[str], Optional[str], Optional[int]]:
    """
    从模型 JSON 中解析调式与拍号，兼容多种字段名。
    """
    if not isinstance(payload_obj, dict):
        return None, None, None
    meta = payload_obj.get("meta")
    if not isinstance(meta, dict):
        meta = payload_obj

    key_signature = (
        meta.get("key_signature")
        or meta.get("key")
        or meta.get("tonality")
    )
    time_signature = (
        meta.get("time_signature")
        or meta.get("meter")
        or meta.get("beat")
    )
    tempo_val = (
        meta.get("tempo_bpm")
        or meta.get("bpm")
        or meta.get("tempo")
    )
    key_text = str(key_signature).strip() if key_signature else None
    time_text = str(time_signature).strip() if time_signature else None
    tempo_bpm: Optional[int] = None
    if tempo_val is not None:
        try:
            tempo_bpm = int(float(tempo_val))
            if tempo_bpm <= 0:
                tempo_bpm = None
        except (TypeError, ValueError):
            tempo_bpm = None
    return (key_text or None), (time_text or None), tempo_bpm


def _normalize_usage_tokens(
    payload: DashScopeChatCompletion,
) -> tuple[Optional[int], Optional[int], Optional[int]]:
    usage = payload.usage
    if usage is None:
        return (None, None, None)

    prompt = usage.prompt_tokens if usage.prompt_tokens is not None else usage.input_tokens
    completion = (
        usage.completion_tokens if usage.completion_tokens is not None else usage.output_tokens
    )
    total = usage.total_tokens
    if total is None and (prompt is not None or completion is not None):
        total = int(prompt or 0) + int(completion or 0)
    return (prompt, completion, total)


async def generate_chords_from_llm(
    song_name: str,
    artist: Optional[str] = None,
    locked_lyrics_text: Optional[str] = None,
    lyrics_source: str = "model-generated",
    lyrics_confidence: float = 0.0,
    low_confidence_warning: bool = False,
    candidate_anomaly_flag: bool = False,
    warning_messages: Optional[list[str]] = None,
) -> dict:
    """
    调用通义兼容接口生成和弦谱文本。

    使用全中文指令降低幻觉；歌手名仅用于定位曲目，不触发风格二次创作。
    返回值：
    - 成功：{"format_version":"v2","chords_text":...,"lines":[...],"raw_text":...}
    - 失败：{"error":"Error: ..."}
    """
    if not settings.DASHSCOPE_API_KEY:
        logger.error("未配置 DASHSCOPE_API_KEY，拒绝调用模型")
        return {"error": "Error: DASHSCOPE_API_KEY 环境变量未设置。"}

    url = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.DASHSCOPE_API_KEY}",
        "Content-Type": "application/json",
    }

    artist_info = f"（歌手：{artist}）" if artist else ""
    locked_lyrics = (locked_lyrics_text or "").strip()
    if locked_lyrics:
        locked_lines = _normalize_lyrics_block(locked_lyrics)
        locked_block = "\n".join(locked_lines)
        prompt = f"""
你是一位资深吉他编配助手。请基于歌曲《{song_name}》{artist_info}与给定歌词，输出**结构化和弦谱 JSON**。

下面是锁定歌词（必须逐行原样使用，禁止改写）：
{locked_block}

必须严格输出 JSON 对象，不要 Markdown，不要代码块，不要解释文字。
JSON 结构如下：
{{
  "format_version": "v2",
  "meta": {{
    "key_signature": "例如 C major / A minor",
    "time_signature": "例如 4/4",
    "tempo_bpm": 例如 92
  }},
  "raw_text": "可读版和弦谱（可选，但建议提供）",
  "lines": [
    {{
      "section": "可选，如 Verse A1 / Chorus",
      "lyric": "必须与上面锁定歌词逐行一致（不允许改写）",
      "chords": [
        {{"symbol":"C","char_index":0}},
        {{"symbol":"Am","char_index":3}}
      ]
    }}
  ]
}}

规则：
1) lyric 必须逐行等于锁定歌词，禁止增删字、同义改写、并行或拆行。
2) 你只需要决定每行和弦与 char_index，不要重新创作歌词内容。
3) char_index 为 0-based，必须对齐演唱时换和弦的字。
4) 连续和弦允许同一 char_index。
5) 前奏行 lyric 可为空字符串，此时 chords 的 char_index 固定为 0。
6) raw_text 的 [Chord] 插入位置须与 char_index 一致。
7) 必须输出 meta.key_signature 与 meta.time_signature；tempo_bpm 尽量给整数。
"""
    else:
        prompt = f"""
你是一位资深吉他编配助手。请基于歌曲《{song_name}》{artist_info}输出**结构化和弦谱 JSON**。

必须严格输出 JSON 对象，不要 Markdown，不要代码块，不要解释文字。
JSON 结构如下：
{{
  "format_version": "v2",
  "meta": {{
    "key_signature": "例如 C major / A minor",
    "time_signature": "例如 4/4",
    "tempo_bpm": 例如 92
  }},
  "raw_text": "可读版和弦谱（可选，但建议提供）",
  "lines": [
    {{
      "section": "可选，如 Verse A1 / Chorus",
      "lyric": "该行纯歌词（不含 [Chord]）",
      "chords": [
        {{"symbol":"C","char_index":0}},
        {{"symbol":"Am","char_index":3}}
      ]
    }}
  ]
}}

规则：
1) 优先给结果，除非歌曲明显不存在，不要整首拒答。
2) 不确定歌词可写 [此处歌词不确定]，但仍要给可弹唱和弦。
3) char_index 为 0-based，必须对齐**演唱时换和弦的那个字**（听众开口的位置）。
   - 例如歌词「让我…」若第一个和弦在唱到「我」时进入，则 char_index=1，而不是默认 0。
   - 不要把 char_index 机械理解为「和弦标记紧邻的第一个字」，除非那正是换和弦的演唱字。
4) 连续和弦允许同一 char_index。
5) 前奏行 lyric 可为空字符串，此时 chords 的 char_index 固定为 0。
6) raw_text 请同步给出标准 [Chord]歌词 行；**插入位置须与 char_index 一致**（例如 char_index=1 时 chord 紧挨在该字前，如「让[C]我…」而非「[C]让我…」）。
7) 如果无法生成 v2，也请至少提供 raw_text（[C]歌词 格式）。
8) 尽量输出 meta.key_signature、meta.time_signature 与 meta.tempo_bpm（整数）。
"""

    payload = {
        "model": "qwen3.6-plus-2026-04-02",
        "messages": [
            {
                "role": "system",
                "content": "你是严谨的吉他编配助手。必须输出可解析 JSON。禁止输出 JSON 以外的任何文本。",
            },
            {"role": "user", "content": prompt},
        ],
        "max_tokens": 4500,
        "temperature": 0.1,
        "enable_search": not bool(locked_lyrics),
        "enable_thinking": False,
    }

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(url, headers=headers, json=payload, timeout=60.0)
            response.raise_for_status()
            data = response.json()
    except httpx.HTTPStatusError as e:
        text = e.response.text
        logger.warning(
            "DashScope HTTP 错误: status=%s body=%s",
            e.response.status_code,
            text[:2000],
        )
        return {"error": f"Error: 模型网关返回 HTTP {e.response.status_code}。"}
    except (httpx.RequestError, json.JSONDecodeError) as e:
        logger.exception("请求或解析 DashScope 响应失败: %s", e)
        return {"error": "Error: 无法连接模型服务或响应无效。"}
    except Exception as e:
        logger.exception("未预期的模型调用错误: %s", e)
        return {"error": "Error: 模型调用出现内部错误。"}

    try:
        parsed = DashScopeChatCompletion.model_validate(data)
    except ValidationError:
        logger.error("DashScope 响应 JSON 结构不符合预期: %s", json.dumps(data)[:2000])
        return {"error": "Error: 模型返回格式异常。"}

    content = parsed.choices[0].message.content.strip()
    if not content:
        logger.error("模型返回空内容")
        return {"error": "Error: 模型返回内容为空。"}

    lyric_mismatch_lines: list[int] = []
    key_signature: Optional[str] = None
    time_signature: Optional[str] = None
    tempo_bpm: Optional[int] = None
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None
    total_tokens: Optional[int] = None
    order_corrected = False
    prompt_tokens, completion_tokens, total_tokens = _normalize_usage_tokens(parsed)
    payload_obj = _extract_json_block(content)
    if payload_obj:
        try:
            raw_text = str(payload_obj.get("raw_text") or "").strip()
            key_signature, time_signature, tempo_bpm = _parse_song_meta(payload_obj)
            line_items = payload_obj.get("lines")
            if not isinstance(line_items, list):
                raise ValueError("lines 字段不是数组")

            lines = [ChordLine.model_validate(item) for item in line_items]
            parsed_raw_lines = _parse_bracket_text_to_lines(raw_text) if raw_text else []

            if locked_lyrics:
                lines, lyric_mismatch_lines, order_corrected = _enforce_locked_lyrics(lines, locked_lyrics)
                if parsed_raw_lines:
                    parsed_locked_lines, parsed_mismatch, parsed_order_corrected = _enforce_locked_lyrics(
                        parsed_raw_lines,
                        locked_lyrics,
                    )
                    if len(parsed_mismatch) < len(lyric_mismatch_lines):
                        lines = parsed_locked_lines
                        lyric_mismatch_lines = parsed_mismatch
                        order_corrected = order_corrected or parsed_order_corrected
            elif raw_text:
                lines = _reconcile_lines_with_raw_text(lines, raw_text)
            lines = _finalize_line_anchors(lines)
            if not raw_text:
                raw_text = "\n".join(
                    _bracket_line_from_structured(line) for line in lines
                )
            if lines and lines[0].chords:
                c0 = lines[0].chords[0]
                logger.info(
                    "谱面锚点样例: 首行首和弦 symbol=%s char_index=%s lyric_head=%r",
                    c0.symbol,
                    c0.char_index,
                    (lines[0].lyric or "")[:32],
                )
            chords_out = "\n".join(_bracket_line_from_structured(line) for line in lines)

            return {
                "format_version": "v2",
                "chords_text": chords_out,
                "raw_text": chords_out,
                "lines": [line.model_dump() for line in lines],
                "lyrics_source": lyrics_source,
                "lyrics_confidence": float(lyrics_confidence),
                "lyric_mismatch_lines": lyric_mismatch_lines,
                "key_signature": key_signature,
                "time_signature": time_signature,
                "tempo_bpm": tempo_bpm,
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": total_tokens,
                "low_confidence_warning": low_confidence_warning,
                "candidate_anomaly_flag": candidate_anomaly_flag,
                "order_corrected": order_corrected,
                "warning_messages": warning_messages or None,
            }
        except Exception as e:
            logger.warning("v2 JSON 校验失败，回退 v1 解析: %s", e)

    # 兜底：将文本按 v1 格式解析为结构化 lines
    fallback_lines = _parse_bracket_text_to_lines(content)
    if locked_lyrics:
        fallback_lines, lyric_mismatch_lines, order_corrected = _enforce_locked_lyrics(
            fallback_lines,
            locked_lyrics,
        )
    fallback_lines = _finalize_line_anchors(fallback_lines)
    if fallback_lines and fallback_lines[0].chords:
        c0 = fallback_lines[0].chords[0]
        logger.info(
            "谱面锚点样例(v1): 首行首和弦 symbol=%s char_index=%s lyric_head=%r",
            c0.symbol,
            c0.char_index,
            (fallback_lines[0].lyric or "")[:32],
        )
    chords_out = "\n".join(_bracket_line_from_structured(line) for line in fallback_lines)
    return {
        "format_version": "v1",
        "chords_text": chords_out,
        "raw_text": chords_out,
        "lines": [line.model_dump() for line in fallback_lines],
        "lyrics_source": lyrics_source,
        "lyrics_confidence": float(lyrics_confidence),
        "lyric_mismatch_lines": lyric_mismatch_lines,
        "key_signature": key_signature,
        "time_signature": time_signature,
        "tempo_bpm": tempo_bpm,
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": total_tokens,
        "low_confidence_warning": low_confidence_warning,
        "candidate_anomaly_flag": candidate_anomaly_flag,
        "order_corrected": order_corrected,
        "warning_messages": warning_messages or None,
    }
