FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV ADRET_SYNC_DB=/data/adret_sync.sqlite

WORKDIR /app
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY adret_sync_api.py /app/adret_sync_api.py
RUN mkdir -p /data

EXPOSE 8787
CMD ["sh", "-c", "uvicorn adret_sync_api:app --host 0.0.0.0 --port ${SERVER_PORT:-${ADRET_SYNC_PORT:-8787}}"]
