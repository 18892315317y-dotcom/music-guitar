from typing import Optional

from pydantic import BaseModel, Field


class ChordGenerateRequest(BaseModel):
    """和弦生成请求体。"""

    song_name: str = Field(..., description="歌曲名称")
    artist: Optional[str] = Field(default=None, description="歌手名（可选，用于消歧）")
    lyrics_text: Optional[str] = Field(
        default=None,
        description="可选：用户提供的锁定歌词（分行）。提供后优先以该歌词做和弦对齐。",
    )


class ChordPosition(BaseModel):
    """和弦锚点：和弦名 + 在歌词中的字符起始索引。"""

    symbol: str = Field(..., description="和弦名，例如 C、Bm、E7")
    char_index: int = Field(
        ...,
        ge=0,
        description=(
            "和弦切换对应的「演唱字」在 lyric 中的 0-based 字符索引（Unicode 码位计数，与常见编程语言 len 一致）；"
            "应对齐听众实际开口换和弦的那个字，而不是机械对齐和弦标记后第一个字。"
        ),
    )
    beat: Optional[float] = Field(default=None, description="可选节拍偏移（专业模式预留）")


class ChordLine(BaseModel):
    """结构化谱面行。"""

    section: Optional[str] = Field(default=None, description="段落名，如 Verse A1 / Chorus")
    lyric: str = Field(..., description="纯歌词文本（不含 [Chord] 标记）")
    chords: list[ChordPosition] = Field(default_factory=list, description="该行和弦事件")


class ChordGenerateResponse(BaseModel):
    """和弦生成响应体（兼容 v1 + v2）。"""

    song_name: str
    chords_text: str
    error: Optional[str] = Field(default=None, description="预留字段，兼容旧客户端")
    format_version: str = Field(default="v1", description="响应格式版本：v1 或 v2")
    lines: Optional[list[ChordLine]] = Field(
        default=None,
        description="v2 结构化谱面数据",
    )
    raw_text: Optional[str] = Field(
        default=None,
        description="原始文本（用于调试或兜底显示）",
    )
    lyrics_source: Optional[str] = Field(
        default=None,
        description="歌词来源：user-provided / ranked-online-candidates / model-generated",
    )
    lyrics_confidence: Optional[float] = Field(
        default=None,
        description="歌词来源置信度（0~1）。",
    )
    lyric_mismatch_lines: Optional[list[int]] = Field(
        default=None,
        description="锁定歌词一致性校验中发生不一致的行号（1-based）。",
    )
    key_signature: Optional[str] = Field(
        default=None,
        description="歌曲调式/调号，例如 C major、A minor。",
    )
    time_signature: Optional[str] = Field(
        default=None,
        description="拍号，例如 4/4、3/4、6/8。",
    )
    tempo_bpm: Optional[int] = Field(
        default=None,
        description="拍速（BPM），例如 72、96、128。",
    )
    prompt_tokens: Optional[int] = Field(
        default=None,
        description="本次生成输入 token 数。",
    )
    completion_tokens: Optional[int] = Field(
        default=None,
        description="本次生成输出 token 数。",
    )
    total_tokens: Optional[int] = Field(
        default=None,
        description="本次生成总 token 数（输入+输出）。",
    )
    low_confidence_warning: Optional[bool] = Field(
        default=None,
        description="歌词候选置信度较低，建议人工核对。",
    )
    candidate_anomaly_flag: Optional[bool] = Field(
        default=None,
        description="歌词候选存在结构或顺序异常风险。",
    )
    order_corrected: Optional[bool] = Field(
        default=None,
        description="后处理是否已对歌词行序/绑定关系做自动修正。",
    )
    warning_messages: Optional[list[str]] = Field(
        default=None,
        description="用于前端展示的提示消息列表。",
    )
