from fastapi import APIRouter

from schemas.storage_req import StorageSnapshot
from services.storage_service import load_snapshot, save_snapshot

router = APIRouter()


@router.get("/snapshot", response_model=StorageSnapshot)
async def get_snapshot() -> StorageSnapshot:
    return load_snapshot()


@router.put("/snapshot", response_model=StorageSnapshot)
async def put_snapshot(snapshot: StorageSnapshot) -> StorageSnapshot:
    return save_snapshot(snapshot)
