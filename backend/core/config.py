import os
from dataclasses import dataclass, field


def _parse_allowed_origins() -> tuple[list[str], bool]:
    """
    从环境变量解析 CORS 来源。

    NOTE: 浏览器不允许 allow_origins=['*'] 与 allow_credentials=True 同时生效；
    生产环境应设置 ALLOWED_ORIGINS（逗号分隔），此时允许携带 Cookie 类凭证。
    """
    raw = os.getenv("ALLOWED_ORIGINS", "").strip()
    if not raw:
        return ["*"], False
    origins = [o.strip() for o in raw.split(",") if o.strip()]
    return (origins if origins else ["*"]), bool(origins)


@dataclass
class Settings:
    """应用配置：敏感信息与跨域策略均来自环境变量。"""

    PROJECT_NAME: str = "吉他和弦生成 API"
    DASHSCOPE_API_KEY: str = field(default_factory=lambda: os.getenv("DASHSCOPE_API_KEY", ""))
    ALLOWED_ORIGINS: list[str] = field(default_factory=list)
    CORS_ALLOW_CREDENTIALS: bool = False

    @classmethod
    def load(cls) -> "Settings":
        origins, creds = _parse_allowed_origins()
        return cls(
            ALLOWED_ORIGINS=origins,
            CORS_ALLOW_CREDENTIALS=creds,
        )


settings = Settings.load()
