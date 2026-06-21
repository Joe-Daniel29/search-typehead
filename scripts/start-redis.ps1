# Starts the 3 local Redis cache nodes (Windows dev, no Docker needed).
# In Docker these are replaced by the redis1/redis2/redis3 services.
$redis = Join-Path $PSScriptRoot "..\redis"
foreach ($port in 6379, 6380, 6381) {
  Start-Process -FilePath "$redis\redis-server.exe" `
    -ArgumentList @("--port", "$port") `
    -WorkingDirectory $redis -WindowStyle Hidden
  Write-Host "started redis on port $port"
}
Start-Sleep -Seconds 1
foreach ($port in 6379, 6380, 6381) {
  $pong = & "$redis\redis-cli.exe" -p $port ping
  Write-Host "port $port -> $pong"
}
