@echo off
setlocal EnableExtensions DisableDelayedExpansion

rem =====================================================================
rem Optional defaults. Existing environment variables take precedence.
rem LAN access: set WEB_HOST to this computer's IPv4 address.
rem Auto-open browser: set WEB_NO_OPEN=0.
rem Extra flags: set WEB_EXTRA_ARGS, for example --trusted-host dsh.example.com
rem =====================================================================
if not defined DSH_ENTERPRISE_ISSUER set "DSH_ENTERPRISE_ISSUER=https://ecom.test.10hxls.com/api"
if not defined DSH_MERCHANT_REPORT_API_BASE set "DSH_MERCHANT_REPORT_API_BASE=https://ecom.test.10hxls.com/api/v1"
if not defined WEB_HOST set "WEB_HOST=127.0.0.1"
if not defined WEB_PORT set "WEB_PORT=3080"
if not defined WEB_NO_OPEN set "WEB_NO_OPEN=1"
if not defined WEB_EXTRA_ARGS set "WEB_EXTRA_ARGS="

set "DSH_CLI="
if defined DSH_CLI_PATH goto :check_explicit_cli
goto :search_local_programs

:check_explicit_cli
if not exist "%DSH_CLI_PATH%" goto :bad_explicit_cli
set "DSH_CLI=%DSH_CLI_PATH%"
goto :cli_found

:bad_explicit_cli
echo [ERROR] DSH_CLI_PATH does not exist:
echo %DSH_CLI_PATH%
echo.
pause
exit /b 1

:search_local_programs
for /d %%D in ("%LOCALAPPDATA%\Programs\*") do if not defined DSH_CLI if exist "%%~fD\resources\runtime\cli\bin\dsh.cmd" set "DSH_CLI=%%~fD\resources\runtime\cli\bin\dsh.cmd"
if defined DSH_CLI goto :cli_found

for /d %%D in ("%ProgramFiles%\*") do if not defined DSH_CLI if exist "%%~fD\resources\runtime\cli\bin\dsh.cmd" set "DSH_CLI=%%~fD\resources\runtime\cli\bin\dsh.cmd"
if defined DSH_CLI goto :cli_found

set "PF86=%ProgramFiles(x86)%"
if not defined PF86 goto :search_path
for /d %%D in ("%PF86%\*") do if not defined DSH_CLI if exist "%%~fD\resources\runtime\cli\bin\dsh.cmd" set "DSH_CLI=%%~fD\resources\runtime\cli\bin\dsh.cmd"
if defined DSH_CLI goto :cli_found

:search_path
for /f "delims=" %%I in ('where dsh.cmd 2^>nul') do if not defined DSH_CLI set "DSH_CLI=%%I"
if defined DSH_CLI goto :cli_found

echo [ERROR] Desktop dsh CLI was not found.
echo.
echo Open Desktop, choose Application ^> Manage dsh Command..., install it,
echo then run this file again.
echo.
echo You can also set DSH_CLI_PATH manually, for example:
echo set "DSH_CLI_PATH=C:\Users\YOUR_USER\AppData\Local\Programs\TenHe-Harness\resources\runtime\cli\bin\dsh.cmd"
echo.
pause
exit /b 1

:cli_found
set "STATE_DIR=%LOCALAPPDATA%\dsh-web"
set "DSH_WEB_LOG=%STATE_DIR%\web.log"
set "DSH_WEB_PID=%STATE_DIR%\web.pid"
set "DSH_WEB_URL=%STATE_DIR%\url.txt"
if not exist "%STATE_DIR%" mkdir "%STATE_DIR%"

if not exist "%DSH_WEB_PID%" goto :start_service
set "OLD_PID="
set /p OLD_PID=<"%DSH_WEB_PID%"
if not defined OLD_PID goto :start_service
tasklist /FI "PID eq %OLD_PID%" /NH 2>nul | find "%OLD_PID%" >nul
if not errorlevel 1 goto :already_running

:start_service
set "NO_OPEN_ARG="
if "%WEB_NO_OPEN%"=="1" set "NO_OPEN_ARG=--no-open"
set "DSH_WEB_COMMAND=web %NO_OPEN_ARG% --host %WEB_HOST% --port %WEB_PORT% %WEB_EXTRA_ARGS%"

echo Starting Web service in the background...
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $q=[char]34; $log=$env:DSH_WEB_LOG; $cli=$env:DSH_CLI; $command='chcp 65001>nul & '+$q+$cli+$q+' '+$env:DSH_WEB_COMMAND+' > '+$q+$log+$q+' 2>&1'; $process=Start-Process -FilePath $env:ComSpec -ArgumentList @('/d','/s','/c',$command) -WindowStyle Hidden -PassThru; Set-Content -LiteralPath $env:DSH_WEB_PID -Value $process.Id -Encoding ascii"
if errorlevel 1 goto :start_failed
set "WEB_PID="
set /p WEB_PID=<"%DSH_WEB_PID%"

set "WEB_URL="
set "WAIT_SECONDS=0"
:wait_url
if exist "%DSH_WEB_LOG%" for /f "usebackq delims=" %%L in (`findstr /B /C:"dsh web: http" "%DSH_WEB_LOG%" 2^>nul`) do set "WEB_URL=%%L"
if defined WEB_URL set "WEB_URL=%WEB_URL:dsh web: =%"
if defined WEB_URL goto :service_ready

tasklist /FI "PID eq %WEB_PID%" /NH 2>nul | find "%WEB_PID%" >nul
if errorlevel 1 goto :service_failed

set /a WAIT_SECONDS+=1
if %WAIT_SECONDS% GEQ 60 goto :service_timeout
timeout /t 1 /nobreak >nul
goto :wait_url

:already_running
set "WEB_URL="
if exist "%DSH_WEB_LOG%" for /f "usebackq delims=" %%L in (`findstr /B /C:"dsh web: http" "%DSH_WEB_LOG%" 2^>nul`) do set "WEB_URL=%%L"
if defined WEB_URL set "WEB_URL=%WEB_URL:dsh web: =%"
echo Web service is already running in the background. PID: %OLD_PID%
if defined WEB_URL echo URL: %WEB_URL%
echo Log: %DSH_WEB_LOG%
echo.
echo You can close this window. The Web service will keep running.
echo Run stop-web.bat to stop the service.
pause
exit /b 0

:service_ready
echo %WEB_URL%>"%DSH_WEB_URL%"
echo Web service started in the background. PID: %WEB_PID%
echo URL: %WEB_URL%
echo Log: %DSH_WEB_LOG%
echo URL file: %DSH_WEB_URL%
echo.
echo You can close this window. The Web service will keep running.
echo Run stop-web.bat to stop the service.
pause
exit /b 0

:service_failed
echo [ERROR] Web service failed to start; the background process exited.
goto :show_log_tail

:service_timeout
echo [ERROR] Timed out waiting for Web service startup.
goto :show_log_tail

:start_failed
echo [ERROR] Could not create the background process.

:show_log_tail
echo.
if exist "%DSH_WEB_LOG%" (
  echo Recent log:
  powershell.exe -NoProfile -Command "Get-Content -LiteralPath $env:DSH_WEB_LOG -Tail 30"
) else (
  echo No log file was created: %DSH_WEB_LOG%
)
echo.
pause
exit /b 1
