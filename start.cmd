@echo off
cd /d "%~dp0backend"
if exist "..\.tools\node\node.exe" set "PATH=%~dp0.tools\node;%PATH%"
call npm.cmd start
