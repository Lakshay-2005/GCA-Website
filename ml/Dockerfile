# Private detector service. Build context is the ml/ directory.
FROM python:3.13-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
COPY service/requirements.txt service/requirements.txt
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch==2.15.0 \
 && pip install -r service/requirements.txt
COPY ml_pipeline/prep.py ml_pipeline/dl.py ml_pipeline/safety.py ml_pipeline/evaluate.py ml_pipeline/
COPY models/gru.pt models/gru_calibration.json models/
COPY service/app.py service/inference.py service/reference.json service/
WORKDIR /app/service
EXPOSE 8000
# Render sets $PORT.
CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000}"]
