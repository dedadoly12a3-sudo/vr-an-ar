[CmdletBinding()]
param(
    [string]$UnityExe = $env:UNITY_EXE,
    [string]$BundleId = 'com.brenpoly.cardboardxr',
    [switch]$Development,
    [switch]$Install,
    [string]$AdbExe = 'adb'
)
$ErrorActionPreference = 'Stop'
$Project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$BuildDir = Join-Path $Project 'Builds'
$Apk = Join-Path $BuildDir 'CardboardXR.apk'
$Log = Join-Path $BuildDir 'android-build.log'
if ([string]::IsNullOrWhiteSpace($UnityExe)) { $UnityExe = 'C:\Program Files\Unity\Hub\Editor\6000.6.0f1\Editor\Unity.exe' }
if (-not (Test-Path -LiteralPath $UnityExe)) { throw "Unity 6000.6.0f1 not found at '$UnityExe'. Install Android Build Support or pass -UnityExe." }
New-Item -ItemType Directory -Force -Path $BuildDir | Out-Null
Remove-Item -LiteralPath $Log -Force -ErrorAction SilentlyContinue
$env:CARDBOARDXR_BUNDLE_ID = $BundleId
if ($Development) { $env:CARDBOARDXR_DEVELOPMENT = '1' } else { Remove-Item Env:CARDBOARDXR_DEVELOPMENT -ErrorAction SilentlyContinue }
Write-Host 'Building CardboardXR for Android with Unity 6000.6.0f1...'
$args = @('-batchmode','-nographics','-quit','-projectPath',$Project,'-buildTarget','Android','-executeMethod','ProjectBootstrap.StereoBuilder.BuildAndroid','-logFile',$Log)
$p = Start-Process -FilePath $UnityExe -ArgumentList $args -Wait -PassThru -NoNewWindow
if ($p.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $Apk)) {
    if (Test-Path -LiteralPath $Log) { Get-Content -LiteralPath $Log -Tail 100 }
    throw "Unity Android build failed (exit $($p.ExitCode)). See $Log"
}
Write-Host "APK built: $Apk"
Get-Item -LiteralPath $Apk | Select-Object FullName,Length,LastWriteTime | Format-List
if ($Install) {
    if (-not (Get-Command $AdbExe -ErrorAction SilentlyContinue)) { throw 'adb not found. Install Android SDK Platform-Tools.' }
    & $AdbExe start-server | Out-Null
    & $AdbExe devices
    & $AdbExe install -r $Apk
    if ($LASTEXITCODE -ne 0) { throw 'APK installation failed. Check USB debugging and adb devices.' }
    & $AdbExe shell am force-stop $BundleId
    & $AdbExe shell monkey -p $BundleId 1
    if ($LASTEXITCODE -ne 0) { throw 'APK installed, but launch failed.' }
}