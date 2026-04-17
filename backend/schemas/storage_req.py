from pydantic import BaseModel, Field


class SavedChordItem(BaseModel):
    id: str
    songName: str
    artist: str
    createdAt: str
    data: dict = Field(default_factory=dict)


class GenerationLogItem(BaseModel):
    id: str
    songName: str
    artist: str
    createdAt: str
    durationMs: float
    promptTokens: int
    completionTokens: int
    totalTokens: int


class StorageSnapshot(BaseModel):
    history_items: list[SavedChordItem] = Field(default_factory=list)
    favorite_items: list[SavedChordItem] = Field(default_factory=list)
    runtime_logs: list[GenerationLogItem] = Field(default_factory=list)
