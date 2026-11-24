#Requires -Version 5.1
<#
.SYNOPSIS
  Starts the portable MySQL 8 server and a mysql client, each in its own terminal window.

.DESCRIPTION
  Window 1 runs:  mysqld --defaults-file=<MySqlRoot>\my.ini --console
  Window 2 runs:  mysql -h 127.0.0.1 -P <Port> -u <User>

  The client is opened only after the server accepts TCP connections, so it never races startup.
  If <Port> is already listening, no second server is started and only the client window opens.

  Windows only. No administrator rights needed.

.PARAMETER MySqlRoot
  Portable MySQL installation containing bin\mysqld.exe and my.ini. Default C:\mysql8.

.PARAMETER Port
  TCP port; must match my.ini. Default 3307.

.PARAMETER User
  MySQL account for the client window. Default root (passwordless after --initialize-insecure).

.PARAMETER Database
  Select this database in the client window. Optional.

.PARAMETER NoClient
  Start only the server window.

.PARAMETER TimeoutSeconds
  How long to wait for the server to accept connections. Default 30.

.EXAMPLE
  .\mysql-console.ps1

.EXAMPLE
  .\mysql-console.ps1 -Database aasbtech_app_v1

.NOTES
  Stop the server with Ctrl+C in its window, or:
    <MySqlRoot>\bin\mysqladmin -h 127.0.0.1 -P <Port> -u root shutdown
#>
[CmdletBinding()]
param(
  [string] $MySqlRoot = 'C:\mysql8',
  [int] $Port = 3307,
  [string] $User = 'root',
  [string] $Database,
  [switch] $NoClient,
  [int] $TimeoutSeconds = 30
)

$ErrorActionPreference = 'Stop'

$mysqld = Join-Path $MySqlRoot 'bin\mysqld.exe'
$mysql = Join-Path $MySqlRoot 'bin\mysql.exe'
$myIni = Join-Path $MySqlRoot 'my.ini'

foreach ($file in @($mysqld, $mysql, $myIni)) {
  if (-not (Test-Path -LiteralPath $file)) {
    throw "Not found: $file (pass -MySqlRoot if MySQL is installed elsewhere)"
  }
}

function Test-PortOpen {
  param([int] $PortNumber, [int] $TimeoutMilliseconds = 400)

  $tcp = [System.Net.Sockets.TcpClient]::new()
  try {
    $connect = $tcp.ConnectAsync('127.0.0.1', $PortNumber)
    if (-not $connect.Wait($TimeoutMilliseconds)) { return $false }
    return $tcp.Connected
  } catch {
    return $false
  } finally {
    $tcp.Dispose()
  }
}

function Start-ConsoleWindow {
  param([string] $Title, [string] $Command)

  # -NoExit keeps the window open after mysqld/mysql exits, so a startup error stays readable.
  $inner = "`$Host.UI.RawUI.WindowTitle = '$Title'; $Command"
  Start-Process powershell.exe -ArgumentList "-NoExit -NoProfile -Command `"$inner`"" -PassThru
}

$ready = Test-PortOpen -PortNumber $Port

if ($ready) {
  Write-Host "Already listening on 127.0.0.1:$Port - not starting a second server."
} else {
  Write-Host "Starting mysqld with $myIni ..."
  $server = Start-ConsoleWindow -Title "MySQL 8 server :$Port" `
    -Command "& '$mysqld' --defaults-file='$myIni' --console"
  Write-Host "  server window: PID $($server.Id)"

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while (-not $ready -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 300
    $ready = Test-PortOpen -PortNumber $Port
  }

  if (-not $ready) {
    Write-Host "mysqld did not accept connections on $Port within $TimeoutSeconds s." -ForegroundColor Red
    Write-Host 'Read the server window for the error; no client was opened.' -ForegroundColor Red
    exit 1
  }

  Write-Host '  server is accepting connections.'
}

if ($NoClient) { exit 0 }

$clientCommand = "& '$mysql' -h 127.0.0.1 -P $Port -u $User"
if ($Database) { $clientCommand = "$clientCommand -D '$Database'" }

$client = Start-ConsoleWindow -Title "mysql :$Port ($User)" -Command $clientCommand
Write-Host "  client window: PID $($client.Id)"
