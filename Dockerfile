FROM python:3.12-slim
ARG COREVO_BUILD_REVISION=local
LABEL org.opencontainers.image.title="Corevo TV" \
    org.opencontainers.image.revision="${COREVO_BUILD_REVISION}" \
    se.corevo.product="corevo-tv"
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
ENV COREVO_BUILD_REVISION=${COREVO_BUILD_REVISION}
ENV COREVO_BIND=0.0.0.0 COREVO_PORT=8080 COREVO_DATA_DIR=/data \
    COREVO_WEB_DIR=/app/web COREVO_ORIGIN=http://localhost:9080
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
COPY server/requirements.txt /app/server/requirements.txt
RUN pip install --no-cache-dir -r /app/server/requirements.txt
COPY server/ /app/server/
COPY corevo_mcp/ /app/corevo_mcp/
COPY web/ /app/web/
COPY media/ /app/media/
COPY tools/preview.py /app/tools/preview.py
COPY Corevo-Home-R2/source/home/launcher/ /app/Corevo-Home-R2/source/home/launcher/
COPY Corevo-Home-R2/source/home/LICENSE /app/Corevo-Home-R2/source/home/LICENSE
COPY LICENSE-R5-MIT.txt /app/LICENSE-R5-MIT.txt
COPY LICENSE NOTICE.md /app/
COPY licenses/ /app/licenses/
RUN chmod -R a+rX /app && mkdir -p /data /media && chown 10001:10001 /data /media
USER 10001:10001
EXPOSE 8080
CMD ["python", "-m", "server"]
