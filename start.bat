@echo off
echo Starting Gorod Govorit Spasibo MVP...
start "Backend (FastAPI)" cmd /k "cd /d %~dp0backend && .venv\Scripts\uvicorn app.main:app --reload --port 8000"
start "Frontend (Vite)" cmd /k "cd /d %~dp0frontend && npm run dev"
echo Backend:  http://localhost:8000/docs
echo Frontend: http://localhost:5173
