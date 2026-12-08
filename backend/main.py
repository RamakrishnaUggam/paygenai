"""Production ASGI entrypoint so `uvicorn main:app` works from `backend/`."""

from app.main import app  # noqa: F401
