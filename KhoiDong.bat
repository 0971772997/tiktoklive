@echo off
chcp 65001 >nul
title TikTok LIVE Music - dang chay (dong cua so nay de tat)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [!] May chua cai Node.js.
  echo      Tai ban LTS tai https://nodejs.org roi chay lai file nay.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\tiktok-live-connector" (
  echo Dang cai thu vien lan dau, doi 1-2 phut...
  call npm install --omit=dev
  if errorlevel 1 (
    echo [!] Cai thu vien that bai. Kiem tra mang roi chay lai.
    pause
    exit /b 1
  )
)

start "" cmd /c "timeout /t 2 >nul & start http://localhost:3939"
node server.js
echo.
echo Phan mem da dung.
pause
