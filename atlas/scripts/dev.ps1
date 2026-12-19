<#
.SYNOPSIS
  One-command launcher for ATLAS Visual Intelligence (Backend + Frontend + HTTPS Tunnel + QR Code).
.EXAMPLE
  .\scripts\dev.ps1
  .\scripts\dev.ps1 -NoTunnel
  .\scripts\dev.ps1 -TunnelProvider ngrok
#>
param(
    [ValidateSet("cloudflared", "ngrok")]
    [string]$TunnelProvider = "cloudflared",
    [switch]$NoTunnel,
    [switch]$Prod
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AtlasRoot = Split-Path -Parent $ScriptDir
$BackendDir = Join-Path $AtlasRoot "backend"
$FrontendDir = Join-Path $AtlasRoot "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$EnvFile = Join-Path $AtlasRoot ".env"

if (-not (Test-Path $VenvPython)) {
    Write-Error "Backend virtual environment not found at $VenvPython. See README.md for setup instructions."
}

# Load .env variables into process environment
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#")) {
            $idx = $line.IndexOf("=")
            if ($idx -gt 0) {
                $k = $line.Substring(0, $idx).Trim()
                $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
                [Environment]::SetEnvironmentVariable($k, $v, "Process")
            }
        }
    }
}

$Port = if ($env:ATLAS_PORT) { $env:ATLAS_PORT } else { "8000" }
$FrontendPort = if ($Prod) { $Port } else { "5173" }
$Token = $env:ATLAS_TOKEN
$TunnelToken = $env:ATLAS_TUNNEL_TOKEN
if ($Prod) {
    [Environment]::SetEnvironmentVariable("ATLAS_SERVE_STATIC", "true", "Process")
}
[Environment]::SetEnvironmentVariable("VITE_BACKEND_HTTP", "http://127.0.0.1:$Port", "Process")
[Environment]::SetEnvironmentVariable("VITE_BACKEND_WS", "ws://127.0.0.1:$Port", "Process")

$Processes = @()
$TunnelLogOut = [System.IO.Path]::GetTempFileName()
$TunnelLogErr = [System.IO.Path]::GetTempFileName()

function Print-QrCode {
    param([string]$Url)
    try {
        $prevOutEnc = [Console]::OutputEncoding
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
        $prevEnc = $env:PYTHONIOENCODING
        $env:PYTHONIOENCODING = "utf-8"
        & $VenvPython -c "import sys, qrcode; qr = qrcode.QRCode(border=1); qr.add_data(sys.argv[1]); qr.make(fit=True); qr.print_ascii(invert=True)" $Url 2>$null
        $env:PYTHONIOENCODING = $prevEnc
        [Console]::OutputEncoding = $prevOutEnc
    } catch {
        # Ignore if qrcode package not installed yet
    }
}

function Stop-AllChildren {
    Write-Host "`nShutting down ATLAS services..." -ForegroundColor Yellow
    foreach ($p in $Processes) {
        if ($p -and -not $p.HasExited) {
            try {
                & taskkill /PID $p.Id /T /F 2>$null | Out-Null
            } catch {
                try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {}
            }
        }
    }
    Remove-Item -Path $TunnelLogOut, $TunnelLogErr -ErrorAction SilentlyContinue
}

try {
    Write-Host "==================================================" -ForegroundColor Cyan
    Write-Host " ATLAS Visual Intelligence - Dev Launcher" -ForegroundColor Cyan
    Write-Host "==================================================" -ForegroundColor Cyan

    # 1. Start FastAPI backend
    Write-Host "[1/3] Starting FastAPI + CUDA Vision backend on port $Port..." -ForegroundColor Green
    $BackendProc = Start-Process -FilePath $VenvPython `
        -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", $Port `
        -WorkingDirectory $BackendDir `
        -PassThru -NoNewWindow
    $Processes += $BackendProc

    # 2. Start Vite frontend (or verify static dist in -Prod mode)
    if ($Prod) {
        $DistDir = Join-Path $FrontendDir "dist"
        if (-not (Test-Path $DistDir)) {
            Write-Host "[2/3] Building production frontend bundle..." -ForegroundColor Green
            Push-Location $FrontendDir
            & npm.cmd run build
            Pop-Location
        } else {
            Write-Host "[2/3] Using built frontend bundle (single-server mode on port $Port)..." -ForegroundColor Green
        }
        $FrontendProc = $BackendProc
    } else {
        Write-Host "[2/3] Starting Vite frontend on port $FrontendPort..." -ForegroundColor Green
        $NpmCmd = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
        if (-not $NpmCmd) { $NpmCmd = "npm" }
        $FrontendProc = Start-Process -FilePath $NpmCmd `
            -ArgumentList "run", "dev" `
            -WorkingDirectory $FrontendDir `
            -PassThru -NoNewWindow
        $Processes += $FrontendProc
    }

    # Wait briefly for backend /health
    $BackendReady = $false
    for ($i = 0; $i -lt 45; $i++) {
        if ($BackendProc.HasExited) {
            throw "Backend exited prematurely with code $($BackendProc.ExitCode)."
        }
        try {
            $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 -ErrorAction Stop
            if ($resp.status -eq "ok") {
                $BackendReady = $true
                Write-Host "      Backend ready: $($resp.yolo_model) on $($resp.device) ($($resp.gpu_name))" -ForegroundColor DarkGreen
                break
            }
        } catch {}
        Start-Sleep -Seconds 1
    }
    if (-not $BackendReady) {
        Write-Warning "Backend did not respond to /health within 45s (still warming up or check logs)."
    }

    Write-Host ""
    Write-Host "Desktop Local URL : http://localhost:$FrontendPort" -ForegroundColor White

    if ($NoTunnel) {
        Write-Host "Tunnel disabled (-NoTunnel). Press Ctrl+C to stop." -ForegroundColor Yellow
        while (-not $BackendProc.HasExited -and -not $FrontendProc.HasExited) {
            Start-Sleep -Seconds 1
        }
        exit 0
    }

    # 3. Start HTTPS Tunnel
    if ($TunnelProvider -eq "cloudflared") {
        $CfCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
        if (-not $CfCmd) {
            foreach ($candidate in @(
                "C:\Program Files (x86)\cloudflared\cloudflared.exe",
                "C:\Program Files\cloudflared\cloudflared.exe"
            )) {
                if (Test-Path $candidate) {
                    $CfCmd = Get-Command $candidate
                    break
                }
            }
        }
        if (-not $CfCmd) {
            Write-Warning "cloudflared not found in PATH."
            Write-Host "Install with:  winget install Cloudflare.cloudflared" -ForegroundColor Yellow
            Write-Host "Or re-run with: .\scripts\dev.ps1 -TunnelProvider ngrok" -ForegroundColor Yellow
            Write-Host "Keeping local servers running on http://localhost:$FrontendPort (Ctrl+C to stop)..."
            while (-not $BackendProc.HasExited -and -not $FrontendProc.HasExited) {
                Start-Sleep -Seconds 1
            }
            exit 0
        }

        if ($TunnelToken) {
            Write-Host "[3/3] Starting Cloudflare Named Tunnel..." -ForegroundColor Green
            $TunnelProc = Start-Process -FilePath $CfCmd.Source `
                -ArgumentList "tunnel", "--no-autoupdate", "run", "--token", $TunnelToken `
                -PassThru -NoNewWindow
            $Processes += $TunnelProc
            Write-Host "Named tunnel active. Open your configured Cloudflare hostname on your phone." -ForegroundColor Green
        } else {
            Write-Host "[3/3] Starting Cloudflare Quick Tunnel (HTTPS -> localhost:$FrontendPort)..." -ForegroundColor Green
            $TunnelProc = Start-Process -FilePath $CfCmd.Source `
                -ArgumentList "tunnel", "--url", "http://localhost:$FrontendPort", "--no-autoupdate" `
                -RedirectStandardOutput $TunnelLogOut `
                -RedirectStandardError $TunnelLogErr `
                -PassThru -NoNewWindow
            $Processes += $TunnelProc

            $PublicUrl = $null
            for ($i = 0; $i -lt 30; $i++) {
                if ($TunnelProc.HasExited) { break }
                $combined = ""
                if (Test-Path $TunnelLogOut) { $combined += (Get-Content $TunnelLogOut -Raw -ErrorAction SilentlyContinue) }
                if (Test-Path $TunnelLogErr) { $combined += (Get-Content $TunnelLogErr -Raw -ErrorAction SilentlyContinue) }
                if ($combined -match "(https://[a-zA-Z0-9-]+\.trycloudflare\.com)") {
                    $PublicUrl = $Matches[1]
                    break
                }
                Start-Sleep -Milliseconds 500
            }

            if ($PublicUrl) {
                $PhoneUrl = if ($Token) { "$PublicUrl/?token=$Token" } else { $PublicUrl }
                Write-Host ""
                Write-Host "==================================================" -ForegroundColor Green
                Write-Host " OPEN THIS HTTPS URL ON YOUR PHONE:" -ForegroundColor Green
                Write-Host " $PhoneUrl" -ForegroundColor Yellow
                Write-Host "==================================================" -ForegroundColor Green
                Print-QrCode -Url $PhoneUrl
            } else {
                Write-Warning "Could not parse trycloudflare.com URL from cloudflared output."
                if (Test-Path $TunnelLogErr) { Get-Content $TunnelLogErr }
            }
        }
    } else {
        $NgrokCmd = Get-Command ngrok -ErrorAction SilentlyContinue
        if (-not $NgrokCmd) {
            Write-Warning "ngrok not found in PATH. Install ngrok or use cloudflared."
            exit 1
        }
        Write-Host "[3/3] Starting ngrok tunnel (HTTPS -> localhost:$FrontendPort)..." -ForegroundColor Green
        $TunnelProc = Start-Process -FilePath $NgrokCmd.Source `
            -ArgumentList "http", $FrontendPort `
            -PassThru -NoNewWindow
        $Processes += $TunnelProc

        $PublicUrl = $null
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 500
            try {
                $tunnels = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -ErrorAction Stop
                $httpsTunnel = $tunnels.tunnels | Where-Object { $_.proto -eq "https" } | Select-Object -First 1
                if ($httpsTunnel) {
                    $PublicUrl = $httpsTunnel.public_url
                    break
                }
            } catch {}
        }

        if ($PublicUrl) {
            $PhoneUrl = if ($Token) { "$PublicUrl/?token=$Token" } else { $PublicUrl }
            Write-Host ""
            Write-Host "==================================================" -ForegroundColor Green
            Write-Host " OPEN THIS HTTPS URL ON YOUR PHONE:" -ForegroundColor Green
            Write-Host " $PhoneUrl" -ForegroundColor Yellow
            Write-Host "==================================================" -ForegroundColor Green
            Print-QrCode -Url $PhoneUrl
        }
    }

    Write-Host "`nPress Ctrl+C to stop all ATLAS services..." -ForegroundColor Cyan
    while (-not $BackendProc.HasExited -and -not $FrontendProc.HasExited) {
        Start-Sleep -Seconds 1
    }
}
finally {
    Stop-AllChildren
}
