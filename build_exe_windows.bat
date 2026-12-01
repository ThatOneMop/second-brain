@echo off
cd /d "%~dp0"
py -3 -m pip install pyinstaller
py -3 -m PyInstaller --onefile --name SecondBrain --add-data "web;web" --add-data "web-app;web-app" run_app.py
echo Done: dist\SecondBrain.exe
pause
