@echo off
chcp 65001 >nul
title Създаване на SDM630Monitor.exe
cd /d "%~dp0"

echo.
echo   Създаване на самостоятелен EXE файл...
echo   (отнема 2-5 минути при първо пускане)
echo.

python -m pip install --quiet pyinstaller flask pymodbus pyserial

python -m PyInstaller --onefile --name SDM630Monitor ^
  --hidden-import pymodbus.client ^
  --hidden-import serial.tools.list_ports ^
  --collect-submodules pymodbus ^
  sdm630_monitor.py

if exist dist\SDM630Monitor.exe (
    echo.
    echo   ГОТОВО! Файлът е тук:  dist\SDM630Monitor.exe
    echo.
    echo   Копирай SDM630Monitor.exe на всяка машина - работи
    echo   без Python. Настройките и логовете се създават
    echo   в папката, където е EXE файлът.
    echo.
) else (
    echo   Нещо се обърка - виж съобщенията по-горе.
)
pause
