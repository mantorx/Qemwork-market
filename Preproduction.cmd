@echo off
cd /d "%~dp0"
docker compose up --build -d --wait --wait-timeout 120 || goto failure
set "NODE=node"
if exist ".tools\node\node.exe" set "NODE=.tools\node\node.exe"
"%NODE%" deploy\smoke.mjs || goto failure
"%NODE%" deploy\preview.mjs || goto failure
exit /b 0
:failure
echo Verifiez Docker Desktop, Node.js et les ports 8080 et 8443.
pause
exit /b 1
