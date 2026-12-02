# Python 3.12.16; multi-platform index verified on 2026-11-08.
FROM python:3.12.16-slim-bookworm@sha256:935c3c5b12357a7e10caa9c1e6ca5692344d97cf229832ef584be2cec9fc03df

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONPATH=/app/src \
    MEDIFACT_DATABASE_PATH=/data/medifact.sqlite3 \
    MEDIFACT_SECURE_COOKIE=false

WORKDIR /app

COPY requirements.lock ./requirements.lock
RUN python -m pip install --no-cache-dir --only-binary=:all: -r requirements.lock \
    && python -m pip check \
    && groupadd --gid 10001 medifact \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin medifact \
    && install -d -m 0700 -o medifact -g medifact /data

COPY src ./src

USER 10001:10001
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import json, urllib.request; r = urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3); assert json.load(r)['status'] == 'ok'"]

CMD ["python", "-m", "uvicorn", "medifact.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-server-header"]
