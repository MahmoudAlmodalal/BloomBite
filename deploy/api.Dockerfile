FROM ghcr.io/astral-sh/uv:0.11.8 AS uv
FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH="/app/.venv/bin:$PATH"
WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock ./
RUN --mount=from=uv,source=/uv,target=/usr/bin/uv --mount=type=secret,id=build_ca \
    if [ -f /run/secrets/build_ca ]; then export SSL_CERT_FILE=/run/secrets/build_ca; fi && \
    uv sync --locked --no-dev --no-install-project --no-cache
COPY --chown=10001:10001 backend/config config
COPY --chown=10001:10001 backend/apps apps
COPY --chown=10001:10001 backend/manage.py deploy/worker.py deploy/probe.py deploy/preflight.py ./
USER 10001:10001
CMD ["gunicorn", "--bind=0.0.0.0:8000", "--workers=3", "--timeout=45", "config.wsgi:application"]
