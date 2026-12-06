$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'IntervalTrial.ps1')
. (Join-Path $PSScriptRoot 'FleetIntervalTrial.ps1')
foreach ($failure in @('none','mixed','second-request','read')) {
    $reports=@((New-XrpIntervalReport),(New-XrpIntervalReport))
    $closed=[System.Collections.Generic.List[int]]::new()
    $live=@($false,$false); $ready=[int[]]@(0)
    $caught=$false
    try {
        Invoke-XrpFleetIntervalTrial -Reports $reports -HoldSeconds 4 -RecoverySeconds 1 -Sleep {} `
            -ReadLink { param($slot,$phase,$status)
                if ($phase -eq 'during' -and (-not $live[0] -or -not $live[1])) { throw 'Requests were not held concurrently' }
                if ($failure -eq 'read' -and $phase -eq 'during') { throw 'synthetic read failure' }
                ConvertTo-XrpLinkSample ([pscustomobject]@{ConnectionInterval=$(if($phase -eq 'during' -and -not ($failure -eq 'mixed' -and $slot -eq 1)){12}else{48});ConnectionLatency=0;LinkTimeout=200}) 'Connected' $phase $status
            } -CreateRequest { param($slot)
                if ($failure -eq 'second-request' -and $slot -eq 1) { throw 'synthetic request failure' }
                $live[$slot]=$true; return $slot+1
            } -ReadRequestStatus { param($slot,$request) 'Success' } `
            -CloseRequest { param($slot,$request) $live[$slot]=$false; $closed.Add($slot) } `
            -OnBothReady { $ready[0]++ }
    } catch { $caught=$true; if ($_.Exception.Message -eq 'Requests were not held concurrently') { throw } }
    $expected=2; if ($failure -eq 'second-request') { $expected=1 }
    if ($closed.Count -ne $expected -or $live[0] -or $live[1]) { throw "Release failed: $failure" }
    if ($failure -eq 'none' -and ($caught -or $ready[0] -ne 1 -or $reports[0].samples.Count -ne 8 -or $reports[1].samples.Count -ne 8)) { throw 'Happy path failed' }
    if ($failure -eq 'mixed' -and ($caught -or $ready[0] -ne 0)) { throw 'One optimized robot must never imply BOTH ready' }
    if ($failure -in @('second-request','read') -and -not $caught) { throw 'Failure was swallowed' }
}
'PASS: dual requests overlap; both reports sampled; partial acquisition and read failure release requests.'
