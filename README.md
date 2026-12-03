# Город говорит спасибо

Демосервис городских заданий для Казани. Жители выполняют задания и обменивают баллы на награды, организаторы создают задания и проверяют отчёты, а модератор согласовывает публикации и разбирает спорные случаи. GigaChat помогает с предварительной проверкой заявок и отчётов.

## Запуск через Docker Compose

Запустите Docker с Compose v2 и выполните из корня проекта:

```bash
docker compose up -d --build --wait
```

Откройте [http://localhost:8080](http://localhost:8080). Для остановки выполните `docker compose down`. Данные сохраняются в Docker-томе.

Для карты 2ГИС задайте `VITE_DGIS_API_KEY` в корневом `.env`. Для поиска адресов в 2ГИС там же задайте `DGIS_GEOCODER_API_KEY`, для GigaChat — `GIGACHAT_AUTH_KEY`. После изменения ключа карты повторите команду запуска с `--build`.

## Запуск без Docker

Понадобятся Python 3.13 и Node.js с npm. Откройте два терминала в корне проекта.

### Терминал 1. Бэкенд

Windows PowerShell:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

Linux и macOS:

```bash
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn app.main:app --reload --port 8000
```

API доступен на [http://localhost:8000/docs](http://localhost:8000/docs).

### Терминал 2. Фронтенд

```bash
cd frontend
npm ci
npm run dev
```

Откройте [http://localhost:5173](http://localhost:5173).

Для подключения GigaChat и поиска адресов в 2ГИС используйте корневой `.env.example` как образец для `backend/.env`. Ключ для подложки карты задаётся в `frontend/.env.local` переменной `VITE_DGIS_API_KEY`.
