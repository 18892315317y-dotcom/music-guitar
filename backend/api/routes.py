from fastapi import APIRouter
from api.endpoints import chords, storage

api_router = APIRouter()
api_router.include_router(chords.router, prefix="/chords", tags=["chords"])
api_router.include_router(storage.router, prefix="/storage", tags=["storage"])
