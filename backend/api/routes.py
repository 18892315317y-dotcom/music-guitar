from fastapi import APIRouter
from api.endpoints import chords

api_router = APIRouter()
api_router.include_router(chords.router, prefix="/chords", tags=["chords"])
