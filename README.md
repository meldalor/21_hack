# Город говорит спасибо

Демосервис городских заданий для Казани. Жители выполняют задания и обменивают баллы на награды, организаторы создают задания, а модератор разбирает спорные случаи.

В этой версии система автоматически публикует заявку или подтверждает текстовый отчёт без фото, если GigaChat рекомендует одобрение, уверенность не ниже 85% и все проверки пройдены. Остальные заявки поступают модератору, а отчёты — организатору. После подтверждения баллы начисляются автоматически.

Модератор может отключить автоопубликацию заявок в своём кабинете. Каждая организация отдельно управляет автоподтверждением своих текстовых отчётов. Оба режима по умолчанию включены. После отключения ИИ продолжает давать рекомендации, а новые решения принимает сотрудник.

## Настройки

Скопируйте `.env.example` в `.env` в корне проекта, рядом с `compose.yaml`. Этот файл используется и в Docker, и при запуске фронтенда и бэкенда в отдельных терминалах.

Укажите `VITE_DGIS_API_KEY` один раз для карты, проверки адресов и автоподсказок. Ключ должен иметь доступ к MapGL JS API, Geocoder API и Suggest API. Если для поиска адресов выдали отдельный ключ, укажите его в `DGIS_GEOCODER_API_KEY`. Без ключей поиск использует демосправочник. Его также можно включить через `ADDRESS_DIRECTORY_MODE=demo`.

Для GigaChat заполните `GIGACHAT_AUTH_KEY` и укажите `GIGACHAT_SCOPE` вашего проекта. При необходимости измените `GIGACHAT_MODEL`.

## Запуск через Docker Compose

Запустите Docker с Compose v2 и выполните из корня проекта:

```bash
docker compose up -d --build --wait
```

Откройте [http://localhost:8080](http://localhost:8080). Для остановки выполните `docker compose down`. Данные сохраняются в Docker-томе.

После изменения настроек бэкенда выполните `docker compose up -d --wait`. После изменения ключа карты повторите команду запуска с `--build`.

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

После изменения `.env` перезапустите оба процесса.
