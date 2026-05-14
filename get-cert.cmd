@echo off
echo ============================================
echo Getting SSL certificate for dev.alembico.com
echo ============================================

:: Refresh PATH to include Node.js
set PATH=%PATH%;C:\Program Files\nodejs

echo.
echo Stopping AlembicOcean service...
net stop alembicocean.exe 2>nul

echo.
echo Running ACME client...
cd /d C:\alembico\ocean-integration
node get-cert.js

echo.
echo Checking cert files...
dir C:\alembico\certs\*.pem 2>nul

echo.
echo Starting AlembicOcean service...
net start alembicocean.exe 2>nul

echo.
echo Testing...
timeout /t 5 /nobreak >nul
curl -k https://localhost/health 2>nul
echo.
curl http://localhost/health 2>nul
echo.

echo ============================================
echo Done! Press any key to close.
echo ============================================
pause
