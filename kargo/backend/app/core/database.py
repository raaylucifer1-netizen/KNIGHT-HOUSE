from supabase import AsyncClient, acreate_client

from .config import get_settings

_client: AsyncClient | None = None


async def get_db() -> AsyncClient:
    global _client
    if _client is None:
        s = get_settings()
        _client = await acreate_client(s.SUPABASE_URL, s.SUPABASE_SERVICE_ROLE_KEY)
    return _client
