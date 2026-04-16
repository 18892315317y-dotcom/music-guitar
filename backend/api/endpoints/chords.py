import logging

from fastapi import APIRouter, HTTPException

from schemas.chord_req import ChordGenerateRequest, ChordGenerateResponse
from services.llm_service import generate_chords_from_llm
from services.lyrics_service import select_best_lyrics

logger = logging.getLogger(__name__)

router = APIRouter()


@router.post("/generate", response_model=ChordGenerateResponse)
async def generate_chords(request: ChordGenerateRequest) -> ChordGenerateResponse:
    """
    根据歌名（及可选歌手）生成吉他和弦谱文本。

    NOTE: api 层不直出模型/网关原始错误，仅返回统一提示；细节写入日志。
    """
    locked_lyrics = (request.lyrics_text or "").strip() or None
    lyrics_source = "user-provided" if locked_lyrics else "model-generated"
    lyrics_confidence = 1.0 if locked_lyrics else 0.0

    if not locked_lyrics:
        selected = await select_best_lyrics(request.song_name, request.artist)
        if selected.lyrics_text:
            locked_lyrics = selected.lyrics_text
            lyrics_source = selected.source
            lyrics_confidence = selected.confidence
        logger.info(
            "歌词候选重排: source=%s confidence=%.3f candidates=%s",
            selected.source,
            selected.confidence,
            selected.candidates_count,
        )

    result = await generate_chords_from_llm(
        request.song_name,
        request.artist,
        locked_lyrics_text=locked_lyrics,
        lyrics_source=lyrics_source,
        lyrics_confidence=lyrics_confidence,
    )

    if result.get("error", "").startswith("Error:"):
        logger.warning("和弦生成失败: %s", str(result.get("error"))[:2000])
        raise HTTPException(
            status_code=503,
            detail="和弦生成服务暂时不可用，请稍后重试。",
        )

    return ChordGenerateResponse(
        song_name=request.song_name,
        chords_text=str(result.get("chords_text", "")),
        format_version=str(result.get("format_version", "v1")),
        raw_text=result.get("raw_text"),
        lines=result.get("lines"),
        lyrics_source=result.get("lyrics_source"),
        lyrics_confidence=result.get("lyrics_confidence"),
        lyric_mismatch_lines=result.get("lyric_mismatch_lines"),
        key_signature=result.get("key_signature"),
        time_signature=result.get("time_signature"),
        tempo_bpm=result.get("tempo_bpm"),
        prompt_tokens=result.get("prompt_tokens"),
        completion_tokens=result.get("completion_tokens"),
        total_tokens=result.get("total_tokens"),
    )
