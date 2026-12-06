#Requires -Version 5.1
[CmdletBinding()]
param([ValidateRange(3,300)][int]$HoldSeconds = 180, [string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'XrpBleInterval.ps1') -FunctionsOnly -OutputDirectory $OutputDirectory -HoldSeconds $HoldSeconds
. (Join-Path $PSScriptRoot 'FleetIntervalTrial.ps1')
$devices = @(); $profiles = @($null,$null); $observations = @($null,$null)
$mutex = $null; $locked = $false; $report = $null; $exitCode = 0
try {
    Initialize-XrpWinRt
    $devices = @(Get-XrpConnectedDevices | Sort-Object Id)
    if ($devices.Count -ne 2) { throw "Found $($devices.Count) eligible connected devices. Connect exactly TWO XRPs in the IDE first. No profile requested." }
    $mutex = [System.Threading.Mutex]::new($false, 'Local\XrpBleIntervalProbe')
    try { $locked = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { throw 'Another interval helper is running. Let it finish first.' }
    for ($slot=0; $slot -lt 2; $slot++) { Write-Host "Windows slot $($slot+1): $($devices[$slot].Name)" }
    Write-Host 'Names/slots are Windows observations, not verified IDE aliases or hardware identities.'
    Write-Host 'Confirm BOTH devices are your two XRPs, including any generic MPY BTSTACK names.'
    Write-Host 'Keep both receiver programs running. This requests a temporary profile for both devices for 180 seconds.'
    if ((Read-Host 'Type YES TWO XRPS to continue, or Enter to cancel') -cne 'YES TWO XRPS') { exit 0 }
    $entries = @((New-XrpIntervalReport), (New-XrpIntervalReport))
    $report = [ordered]@{ report_version=3; kind='dual-xrp-interval'; started_utc=[DateTime]::UtcNow.ToString('o'); finished_utc=$null; error=$null; devices=$entries }
    for ($slot=0; $slot -lt 2; $slot++) {
        $entries[$slot].device_name = $devices[$slot].Name
        $entries[$slot].selection_name_kind = $devices[$slot].NameKind
        $entries[$slot].operator_confirmed_xrp = $true
        $profiles[$slot] = Wait-XrpWinRt ([Windows.Devices.Bluetooth.BluetoothLEDevice]::FromIdAsync($devices[$slot].Id)) ([Windows.Devices.Bluetooth.BluetoothLEDevice])
        if ($null -eq $profiles[$slot]) { throw 'Windows denied access to a selected device.' }
    }
    $preferred = [Windows.Devices.Bluetooth.BluetoothLEPreferredConnectionParameters]::ThroughputOptimized
    Invoke-XrpFleetIntervalTrial -Reports $entries -HoldSeconds $HoldSeconds -ReadLink {
        param($slot,$phase,$status)
        $device = $profiles[$slot]
        if ($phase -eq 'after') {
            if ($null -eq $observations[$slot]) { $observations[$slot] = Wait-XrpWinRt ([Windows.Devices.Bluetooth.BluetoothLEDevice]::FromIdAsync($devices[$slot].Id)) ([Windows.Devices.Bluetooth.BluetoothLEDevice]) }
            $device = $observations[$slot]
        }
        $state = [string]$device.ConnectionStatus
        $parameters = $null
        if ($state -eq 'Connected') { $parameters = $device.GetConnectionParameters() }
        ConvertTo-XrpLinkSample $parameters $state $phase $status
    } -CreateRequest { param($slot) $profiles[$slot].RequestPreferredConnectionParameters($preferred) } `
      -ReadRequestStatus { param($slot,$request) [string]$request.Status } `
      -CloseRequest { param($slot,$request)
        try { ([System.IDisposable]$request).Dispose() } finally {
            ([System.IDisposable]$profiles[$slot]).Dispose(); $profiles[$slot]=$null; $entries[$slot].device_reference_released=$true
        }
      } -OnSample { param($slot,$sample)
        Write-Host ("SLOT {0} {1}: interval={2} ms; connected={3}; request={4}" -f ($slot+1),$sample.phase,$sample.interval_ms,$sample.connected,$sample.request_status)
      } -OnBothReady { Write-Host 'BOTH_15MS_READY: three consecutive sweeps at 15 ms for BOTH devices. Start the dual test now; keep this helper open.' -ForegroundColor Cyan }
} catch {
    $exitCode=1; Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
    if ($null -ne $report) { $report.error=$_.Exception.Message }
} finally {
    for ($slot=0; $slot -lt 2; $slot++) {
        if ($null -ne $profiles[$slot]) { try { ([System.IDisposable]$profiles[$slot]).Dispose() } catch { $exitCode=1 } }
        if ($null -ne $observations[$slot]) { try { ([System.IDisposable]$observations[$slot]).Dispose(); $entries[$slot].observation_reference_released=$true } catch { $exitCode=1 } }
    }
    if ($locked) { $mutex.ReleaseMutex() }; if ($null -ne $mutex) { $mutex.Dispose() }
    if ($null -ne $report) {
        foreach ($entry in $entries) { if ($entry.release_error) { $exitCode=1 } }
        $report.finished_utc=[DateTime]::UtcNow.ToString('o'); Save-XrpIntervalReport $report
    }
}
exit $exitCode
