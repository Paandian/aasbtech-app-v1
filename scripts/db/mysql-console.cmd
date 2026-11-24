@echo off
rem Portable MySQL 8: server window + mysql client window. See docs/dev-environment.md.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0mysql-console.ps1" %*
if errorlevel 1 pause
