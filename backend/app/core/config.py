from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "DICT Horizon API"
    app_display_name: str = "DICT 远见视界"
    app_english_name: str = "DICT Horizon"
    app_full_name: str = "运营商政企 DICT 商机情报与项目决策支撑系统"
    app_slogan_zh: str = "从公开信息到 DICT 项目决策"
    app_slogan_en: str = "From public signals to DICT project decisions"
    app_version: str = "0.2.0"
    app_env: str = "development"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    jwt_secret_key: str = "dict-horizon-dev-secret-change-in-prod-2026"
    jwt_expire_minutes: int = 720

    # MySQL 5.7 连接串
    database_url: str = (
        "mysql+pymysql://root:root@127.0.0.1:3306/dict_horizon?charset=utf8mb4"
    )

    # 大模型配置：当前默认 demo，后期切换 llama_cpp（兼容 llama-server OpenAI 协议）
    llm_provider: Literal["demo", "llama_cpp"] = "demo"
    llm_base_url: str = "http://127.0.0.1:8080/v1"
    llm_api_key: str = "not-required"
    llm_model_name: str = "demo-rule-v1"
    llm_temperature: float = 0.2
    llm_timeout_seconds: int = 60

    # 短信认证网关配置（通过 WireGuard 隧道内加密 UDP 对接 Windows 短信网关）
    sms_gateway_mode: Literal["wg_udp"] = "wg_udp"
    sms_gateway_host: str = "10.66.0.2"
    sms_gateway_port: int = 19820
    sms_gateway_psk: str = ""
    sms_gateway_timeout_seconds: float = 6.0
    sms_code_ttl_seconds: int = 300
    sms_send_cooldown_seconds: int = 60

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
