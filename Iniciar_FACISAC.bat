@echo off
title Servidor FACISAC - Estudio Contable
cd /d "%~dp0"
echo =========================================================
echo       INICIANDO SISTEMA WEB LOCAL - FACISAC
echo =========================================================
echo Abriendo en http://localhost:8000 ...
start http://localhost:8000
"C:\Users\lenar\AppData\Local\Programs\Python\Python314\python.exe" main.py
pause
