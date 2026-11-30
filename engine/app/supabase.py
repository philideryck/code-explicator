"""Accès à Supabase avec le jeton de l'utilisateur : le RLS s'applique comme dans le navigateur."""

from __future__ import annotations

from datetime import datetime, timezone

import httpx

from .config import Settings


class SupabaseError(Exception):
    pass


class SupabaseClient:
    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        self.base = settings.supabase_url.rstrip("/")
        self.key = settings.supabase_publishable_key
        self.http = http

    def _headers(self, token: str, **extra: str) -> dict[str, str]:
        return {"apikey": self.key, "Authorization": f"Bearer {token}", **extra}

    async def get_user(self, token: str) -> dict | None:
        resp = await self.http.get(f"{self.base}/auth/v1/user", headers=self._headers(token))
        if resp.status_code != 200:
            return None
        return resp.json()

    async def count_today(self, token: str) -> int:
        start = datetime.now(timezone.utc).strftime("%Y-%m-%dT00:00:00Z")
        resp = await self.http.head(
            f"{self.base}/rest/v1/explanations",
            params={"select": "id", "created_at": f"gte.{start}"},
            headers=self._headers(token, Prefer="count=exact"),
        )
        if resp.status_code not in (200, 206):
            raise SupabaseError(f"comptage impossible ({resp.status_code})")
        total = resp.headers.get("content-range", "*/0").split("/")[-1]
        return int(total) if total.isdigit() else 0

    async def save_explanation(self, token: str, row: dict) -> dict:
        resp = await self.http.post(
            f"{self.base}/rest/v1/explanations",
            json=row,
            headers=self._headers(token, Prefer="return=representation"),
        )
        if resp.status_code not in (200, 201):
            raise SupabaseError(f"enregistrement impossible ({resp.status_code}) {resp.text[:200]}")
        return resp.json()[0]
