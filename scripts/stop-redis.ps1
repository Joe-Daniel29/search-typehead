# Stops all local redis-server.exe processes started for dev.
Get-Process redis-server -ErrorAction SilentlyContinue | Stop-Process -Force
Write-Host "stopped all local redis-server processes"
