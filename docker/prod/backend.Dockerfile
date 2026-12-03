FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt && useradd --uid 10001 --create-home app
COPY --chown=app:app backend/apps ./apps
COPY --chown=app:app backend/config ./config
COPY --chown=app:app backend/manage.py ./manage.py
COPY --chown=app:app backend/templates ./templates
COPY --chown=app:app backend/static ./static
COPY --chown=app:app backend/frontend_public ./frontend_public
RUN mkdir -p /app/media /app/staticfiles /app/private-media && chown -R app:app /app/media /app/staticfiles /app/private-media
USER app
EXPOSE 8000
CMD ["daphne", "-b", "0.0.0.0", "-p", "8000", "--access-log", "/dev/null", "config.asgi:application"]
