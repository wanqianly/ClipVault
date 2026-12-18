@echo off
chcp 65001 >nul
powershell -NoProfile -Command "try { Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:4688/api/shutdown' -TimeoutSec 2 | Out-Null; Write-Host 'ClipVault 本地服务已安全停止。' } catch { Write-Host 'ClipVault 当前未在运行。' }"
timeout /t 2 >nul
