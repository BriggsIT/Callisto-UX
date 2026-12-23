$logFile = "$PSScriptRoot\WakeServer.log"
$timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"

try {
    $wol = "C:\Program Files (x86)\WMoL\WakeMeOnLan.exe"
    $mac = "AA-BB-CC-DD-EE-FF"
    
    Start-Process -FilePath $wol -ArgumentList "/wakeup $mac" -WindowStyle Hidden -Wait

    $message = "[$timestamp] SUCCESS - Magic packet sent to $mac"
    Write-Host $message -ForegroundColor Green
    Add-Content -Path $logFile -Value $message

    Write-Host "Waiting for server to come online..." -ForegroundColor Yellow
    $online = $false
    for ($i = 0; $i -lt 24; $i++) {
        Start-Sleep -Seconds 5
        if (Test-Connection -ComputerName "192.168.0.10" -Count 1 -Quiet) {
            $online = $true
            break
        }
    }

    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    if ($online) {
        $message = "[$timestamp] SUCCESS - Server is online and responding to ping"
        Write-Host $message -ForegroundColor Green
    } else {
        $message = "[$timestamp] WARNING - Packet sent but server did not respond within 120 seconds"
        Write-Host $message -ForegroundColor Yellow
    }
    Add-Content -Path $logFile -Value $message

} catch {
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $message = "[$timestamp] ERROR - $_"
    Write-Host $message -ForegroundColor Red
    Add-Content -Path $logFile -Value $message
}

Read-Host "Press Enter to close"