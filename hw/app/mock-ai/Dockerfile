# ตัวประมวลผลจำลอง (DESIGN 7 ส่วนที่ 3) · API contract เดียวกับ GPU (DESIGN 5)
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server.py .
EXPOSE 9000
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "9000", "--workers", "1", "--no-access-log"]
