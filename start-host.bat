@echo off
rem Double-click to host Noodle Riot online from this PC.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org then run this again. & pause & exit /b 1)
if not exist node_modules\ws (echo Installing the one dependency, once... & call npm install --no-fund --no-audit || (pause & exit /b 1))
start "" http://localhost:3000
node server.js %*
pause
