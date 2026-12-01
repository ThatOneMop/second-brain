@echo off
title Second Brain - Chief of Staff
cd /d "%~dp0"
where py >nul 2>nul && (set PY=py -3) || (set PY=python)
%PY% --version >nul 2>nul || (
  echo Python 3 is not installed. Get it free from https://www.python.org/downloads/  ^(tick "Add Python to PATH"^)
  pause & exit /b 1
)
if not exist data\brain.db (
  echo First run: loading the example data...
  %PY% -m secondbrain import examples\demo-notes
)
%PY% -m secondbrain serve
pause
