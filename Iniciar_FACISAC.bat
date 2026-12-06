@echo off
setlocal
title FACISAC-WEB - Estudio Contable y Empresa FACISAC
cd /d "%~dp0"

if exist "%LOCALAPPDATA%\Programs\nodejs" (
    set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
)

set "PYTHON_EXE=C:\Users\lenar\AppData\Local\Programs\Python\Python314\python.exe"
if not exist "%PYTHON_EXE%" (
    set "PYTHON_EXE=python"
)

echo =========================================================
echo       INICIANDO SISTEMA WEB LOCAL - FACISAC-WEB
echo =========================================================

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js no esta instalado o no se encuentra en PATH.
    echo Instala Node.js LTS en "%LOCALAPPDATA%\Programs\nodejs" o en el sistema.
    pause
    exit /b 1
)

if not exist "frontend\node_modules" (
    echo [1/3] Instalando dependencias de Next.js en frontend\...
    pushd "%~dp0frontend"
    call npm install
    if errorlevel 1 (
        popd
        echo [ERROR] Fallo npm install en frontend\.
        pause
        exit /b 1
    )
    popd
)

if not exist "frontend\.next" (
    echo [1/3] Compilando frontend Next.js por primera vez...
    pushd "%~dp0frontend"
    call npm run build
    if errorlevel 1 (
        popd
        echo [ERROR] Fallo npm run build en frontend\.
        pause
        exit /b 1
    )
    popd
)

echo [2/3] Iniciando backend FastAPI en http://127.0.0.1:8000 ...
start "FACISAC Backend (FastAPI)" cmd /k "cd /d "%~dp0" && "%PYTHON_EXE%" -m uvicorn main:app --host 127.0.0.1 --port 8000"

timeout /t 2 /nobreak >nul

echo [3/3] Iniciando frontend Next.js en http://localhost:3000 ...
start "FACISAC Frontend (Next.js)" cmd /k "cd /d "%~dp0frontend" && set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%" && npm run start"

timeout /t 3 /nobreak >nul
start "" "http://localhost:3000"

echo.
echo Sistema iniciado:
echo   - Frontend Next.js : http://localhost:3000
echo   - Backend FastAPI  : http://127.0.0.1:8000
echo.
endlocal
