Set-StrictMode -Version Latest

# Callback-based core: no WinRT, radio or sleep in tests. Release both requests
# before observing AFTER. A failure on either device still releases its peer.
function Invoke-XrpFleetIntervalTrial {
    param([Parameter(Mandatory)][object[]]$Reports,
        [Parameter(Mandatory)][scriptblock]$ReadLink,
        [Parameter(Mandatory)][scriptblock]$CreateRequest,
        [Parameter(Mandatory)][scriptblock]$ReadRequestStatus,
        [Parameter(Mandatory)][scriptblock]$CloseRequest,
        [scriptblock]$Sleep = { Start-Sleep -Seconds 1 },
        [scriptblock]$OnSample = { param($slot, $sample) },
        [scriptblock]$OnBothReady = {},
        [ValidateRange(3,300)][int]$HoldSeconds = 180,
        [ValidateRange(1,30)][int]$RecoverySeconds = 10)
    if ($Reports.Count -ne 2) { throw 'Exactly two reports are required.' }
    $requests = @($null, $null)
    try {
        for ($i = 0; $i -lt 3; $i++) {
            for ($slot = 0; $slot -lt 2; $slot++) {
                $sample = & $ReadLink $slot 'before' ''
                $Reports[$slot].samples.Add($sample)
                & $OnSample $slot $sample
                if (-not $sample.connected) { throw 'A selected Bluetooth device is disconnected.' }
            }
            & $Sleep
        }
        foreach ($report in $Reports) {
            if ($null -eq (Get-XrpIntervalSummary $report.samples.ToArray()).baseline_interval_ms) { throw 'A baseline is unknown or unstable. No profiles requested.' }
        }
        for ($slot = 0; $slot -lt 2; $slot++) {
            $requests[$slot] = & $CreateRequest $slot
            if ($null -eq $requests[$slot]) { throw 'Windows did not return a request.' }
            $Reports[$slot].request_created = $true
        }
        $consecutive = 0
        for ($i = 0; $i -lt $HoldSeconds; $i++) {
            $both = $true
            for ($slot = 0; $slot -lt 2; $slot++) {
                $status = [string](& $ReadRequestStatus $slot $requests[$slot])
                $Reports[$slot].request_status = $status
                $sample = & $ReadLink $slot 'during' $status
                $Reports[$slot].samples.Add($sample)
                & $OnSample $slot $sample
                if (-not $sample.connected -or $status -in @('AccessDenied','DeviceNotAvailable')) { throw 'A Bluetooth connection or profile request failed.' }
                if ($sample.interval_ms -ne 15 -or $status -ne 'Success') { $both = $false }
            }
            if ($both) { $consecutive++ } else { $consecutive = 0 }
            if ($consecutive -eq 3) { & $OnBothReady }
            & $Sleep
        }
    } finally {
        for ($slot = 0; $slot -lt 2; $slot++) {
            if ($null -ne $requests[$slot]) {
                try { & $CloseRequest $slot $requests[$slot]; $Reports[$slot].request_released = $true }
                catch { $Reports[$slot].release_error = $_.Exception.Message }
            }
        }
    }
    for ($i = 0; $i -lt $RecoverySeconds; $i++) {
        for ($slot = 0; $slot -lt 2; $slot++) {
            $sample = & $ReadLink $slot 'after' ''
            $Reports[$slot].samples.Add($sample)
            & $OnSample $slot $sample
        }
        & $Sleep
    }
    foreach ($report in $Reports) { $report.summary = Get-XrpIntervalSummary $report.samples.ToArray() }
}
