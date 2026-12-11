@echo off
copy /Y "%~dp0brand.public.js" "%~dp0brand.js" >nul
echo 已切換成公開版外觀。到 chrome://extensions/ 重新載入擴充功能就會生效。
pause
