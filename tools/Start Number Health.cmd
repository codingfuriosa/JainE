@echo off
rem Double-click: starts Number Health on this computer and opens the page. Close this window to stop it.
cd /d "%~dp0.."
start "" http://localhost:5512/number_health.html
node tools\number-health-local.mjs
pause
