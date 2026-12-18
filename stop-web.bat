@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "STATE_DIR=%LOCALAPPDATA%\dsh-web"
set "DSH_WEB_PID=%STATE_DIR%\web.pid"
set "DSH_WEB_URL=%STATE_DIR%\url.txt"

if not exist "%DSH_WEB_PID%" goto :not_running
set "WEB_PID="
set /p WEB_PID=<"%DSH_WEB_PID%"
if not defined WEB_PID goto :invalid_pid

echo Stopping Web service, PID: %WEB_PID%...
taskkill /PID %WEB_PID% /T /F >nul 2>&1
set "STOP_RESULT=%ERRORLEVEL%"
del /q "%DSH_WEB_PID%" >nul 2>&1
del /q "%DSH_WEB_URL%" >nul 2>&1

if "%STOP_RESULT%"=="0" goto :stopped
echo No running background process was found. Cleaned the PID file.
pause
exit /b 0

:stopped
echo Web service stopped.
pause
exit /b 0

:invalid_pid
del /q "%DSH_WEB_PID%" >nul 2>&1
echo Invalid PID file. Cleaned it.
pause
exit /b 1

:not_running
echo Web service is not running in the background.
pause
exit /b 0
