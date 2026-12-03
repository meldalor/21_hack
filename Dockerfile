FROM node:22-bookworm-slim AS frontend-build
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src ./src
ARG VITE_DGIS_API_KEY
RUN npm run build

FROM python:3.13-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATABASE_URL=sqlite:////data/app.db \
    UPLOADS_DIR=/data/uploads \
    FRONTEND_DIST_DIR=/srv/frontend
WORKDIR /srv/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && groupadd --system app \
    && useradd --system --gid app app \
    && mkdir -p /data/uploads \
    && chown -R app:app /data
COPY backend/app ./app
COPY --from=frontend-build /build/dist /srv/frontend
COPY --from=frontend-build /build/node_modules/@fontsource-variable/golos-text/LICENSE /srv/frontend/assets/golos-text-LICENSE.txt
USER app
EXPOSE 8080
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
