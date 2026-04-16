"""DashScope chat completions 响应体的最小结构化校验（不信任上游 JSON 形状）。"""

from pydantic import BaseModel, Field


class _ChatMessage(BaseModel):
    content: str


class _ChatChoice(BaseModel):
    message: _ChatMessage


class _ChatUsage(BaseModel):
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None


class DashScopeChatCompletion(BaseModel):
    """compatible-mode /v1/chat/completions 的成功响应子集。"""

    choices: list[_ChatChoice] = Field(min_length=1)
    usage: _ChatUsage | None = None
