# syntax=docker/dockerfile:1

# --- Stage 1: Build Vite PWA ---
FROM node:22-alpine AS frontend-builder

WORKDIR /frontend

RUN corepack enable

COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY frontend/ ./
RUN pnpm build


# --- Stage 2: Django + Gunicorn + WhiteNoise single-origin runtime ---
FROM python:3.13-slim AS backend-runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DJANGO_SERVE_FRONTEND=True \
    FRONTEND_DIST_DIR=/app/frontend_dist \
    PORT=8000 \
    GUNICORN_WORKERS=2 \
    GUNICORN_THREADS=2 \
    GUNICORN_TIMEOUT=60

WORKDIR /app

RUN groupadd --system appgroup && useradd --system --gid appgroup --home /app appuser

COPY backend/pyproject.toml /app/pyproject.toml
COPY backend/manage.py /app/manage.py
COPY backend/config /app/config
COPY backend/finance /app/finance
COPY backend/entrypoint.sh /app/entrypoint.sh

RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir . \
    && chmod +x /app/entrypoint.sh

COPY --from=frontend-builder /frontend/dist /app/frontend_dist

RUN DJANGO_DEBUG=False \
    DJANGO_SECRET_KEY=build-only-placeholder-secret-key-not-used-at-runtime-0123456789 \
    DJANGO_CACHE_BACKEND=locmem \
    python manage.py collectstatic --noinput \
    && chown -R appuser:appgroup /app

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/healthz/', timeout=3)" || exit 1

ENTRYPOINT ["/app/entrypoint.sh"]
