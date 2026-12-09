# HydroFarm web service: React front end built with Node, served by Flask/gunicorn.
# Railway builds this file for the "web" service (Root Directory = repository root).

FROM node:22-alpine AS front
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build -- --outDir /out --emptyOutDir

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=front /out ./hydrofarm/static
RUN useradd --create-home --uid 10001 app && chown -R app /app
USER app
ENV PORT=8080
EXPOSE 8080
# ONE worker only: the simulator runs inside the worker process
CMD ["sh", "-c", "exec gunicorn -w 1 --threads 16 --timeout 60 --graceful-timeout 20 -b 0.0.0.0:${PORT} hydrofarm.wsgi:app"]
