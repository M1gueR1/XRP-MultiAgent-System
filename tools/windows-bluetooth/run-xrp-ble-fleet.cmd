@echo off
setlocal
title Two XRP Bluetooth interval observation
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0XrpBleFleetInterval.ps1" -HoldSeconds 180
pause
endlocal
