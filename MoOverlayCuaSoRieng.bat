@echo off
rem Mo overlay trong 1 cua so Edge rieng (tu phat tieng, khong can bam), dung de "Chup cua so" trong TikTok LIVE Studio.
rem Them chu "ngang" sau ten file de mo bo cuc ngang:  MoOverlayCuaSoRieng.bat ngang
cd /d "%~dp0"
set "URL=http://localhost:3939/overlay?bg=aurora"
set "SIZE=540,960"
if /i "%1"=="ngang" (
  set "URL=http://localhost:3939/overlay?bg=aurora&layout=landscape"
  set "SIZE=960,540"
)
start "" msedge --app="%URL%" --autoplay-policy=no-user-gesture-required --window-size=%SIZE% --user-data-dir="%~dp0data\edge-overlay" --no-first-run
