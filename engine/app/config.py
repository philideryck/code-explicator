"""Réglages du moteur, lus depuis les variables d'environnement (ou un fichier .env)."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    supabase_url: str = ""
    supabase_publishable_key: str = ""
    anthropic_model: str = "claude-opus-5-5"
    anthropic_effort: str = "medium"
    max_code_chars: int = 20_000
    # Mode Structure : gros fichiers, blocs analysés en parallèle par un modèle plus économique.
    max_structure_chars: int = 1_000_000
    anthropic_bulk_model: str = "claude-sonnet-5-5"
    structure_concurrency: int = 4
    daily_quota: int = 50
    cors_origins: str = "http://localhost:3000"
    # Le site sur Render, quel que soit le suffixe que Render ajoute à son adresse.
    cors_origin_regex: str = r"https://code-explicator-(web|app)(-[a-z0-9]+)?\.onrender\.com"

    @property
    def cors_list(self) -> list[str]:
        origins = []
        for o in self.cors_origins.split(","):
            o = o.strip().rstrip("/")
            if o:
                # Render fournit parfois l'hôte seul (sans https://).
                origins.append(o if "://" in o else f"https://{o}")
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
