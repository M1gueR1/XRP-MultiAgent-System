# Two XRP reception test at 25 Hz per robot

This finite synthetic test sends 1500 planned neutral samples to **each** XRP
over the same 60-second laptop clock window (3000 planned total). It does not
actuate motors, measure RTT, test relaying, or prove RoboCup command performance.
Do not interpret total reception divided by 60 as a per-robot frequency.

## Preparation

1. Upload the complete updated `XRP_MicroPython/XRPExamples/ble_30hz_receiver.py`
   to **both** robots, preferably via USB. Save/upload without Run while using
   USB, then disconnect the IDE USB sessions. Keep physical cables for power.
   An already prepared MultiAgentLib needs no update. Preserve the existing
   5 ms BLE output setting; no firmware, BLE module or C binary update is needed.
2. Connect both robots by Bluetooth in Multi-agent lab. Run the receiver on each
   using **Run in this XRP**, not Run in all. Check READY and **revision 7** on
   **both** terminals. The expected path on the older XRP is
   `RATE_TEST_READER: ble-uart-buffered-32`; native `ble-data` is labelled separately.
   An incompatible UART fails explicitly; share the error instead of repairing
   firmware for this experiment. The programs each have a five-minute window.
3. Open `tools/windows-bluetooth/run-xrp-ble-fleet.cmd` (Windows 11). Do not use
   the single-robot interval helper concurrently. Confirm **YES TWO XRPS** only
   when the two Windows candidates are your robots. Windows names and slot 1/2
   are not verified hardware identities or IDE aliases; the report says so.
4. The helper observes baselines and holds two temporary profile requests
   concurrently for 180 seconds. Wait for **BOTH_15MS_READY**, which requires
   three consecutive sweeps where **both** report connected, Success and 15 ms.
   If either cannot maintain that interval, keep the report and stop this
   optimized-profile experiment. Request acceptance alone is not evidence.

## One trial

5. Open **Team Message Log > Two-XRP 25 Hz test**. It requires exactly two ready
   BLE sessions. Confirm **15 ms for BOTH connections**, keep without-response
   checked where supported, then choose **Start both · 60 seconds**. Native DATA
   and unsupported UART write modes are recorded honestly per robot; compare
   the actual paths and modes when interpreting results.
6. Keep the browser tab visible. Do not Run, upload, switch programs, Repair or
   issue movement commands during measurement. Both START confirmations must
   arrive before a common future send deadline is chosen. This synchronizes
   laptop scheduling, not simultaneous radio arrival or robot clocks.
7. Wait through arming, sending, draining and finishing. Inspect each robot's
   written count, within-window count, Hz, omissions, late arrivals, unconfirmed
   writes and P95/max arrival gap in the JSON. In-window reception starts at the
   first sample on each robot, as in the single test. It excludes constant initial
   transport delay and cannot measure one-way latency without clock synchronization.
8. Export **trials JSON**, including failed/partial attempts, and retain the
   Windows **REPORT** JSON. Each per-robot record includes alias, hardware ID,
   session ID, run token, actual reader revision/path, GATT timings, skipped
   slots, frozen counters and a separate rate. The group marks the workload as
   a simultaneous cohort, not a single-robot measurement.
9. Let the Windows helper finish normally, release both requests and observe
   AFTER on both connections. Do not stop it with Ctrl+C during measurement.

## Reproducibility and limits

First assess the initial trial. If satisfactory, repeat for **three trials total**
under the same conditions. Before each new trial rerun the receivers on both
robots, launch a fresh fleet helper and reconfirm BOTH_15MS_READY. The dialog
counts completed attempts and exports all its attempts; completion is not a
claim that either robot attained 25 Hz. Export before reloading the page.

Each robot retains one outstanding sample write and a 60-sample unreported
window; neither queues stale samples indefinitely. Samples keep the 150 ms TTL.
Expired samples and backpressure omissions are counted and not replayed. Health
checks, identity and TTL/ACK handling are preserved. On user cancellation,
disconnect, replaced session, hidden tab or a failed peer, both tests stop;
original-link CANCEL attempts are bounded and both temporary leases are restored.
No automatic reconnect or boot repair is part of the test. A stuck OS write is
not cancellable; at most one benchmark frame per robot can remain in flight.

The Windows helper uses the same exclusivity mutex as the single helper. Its
report contains two observation series. Cross their UTC timestamps with both
`sendStartedAt`/`sendFinishedAt` windows; a browser checkbox alone is not proof
that the native interval stayed at 15 ms. Neither shared adapter capacity nor
two simultaneous optimized profiles have been verified on the physical robots
by automated tests. A robot-to-robot relay and real RoboCup commands are later,
separate experiments after this reception test is assessed.

## Automated verification

Frontend fake-time tests cover 3000 planned/delivered samples, a shared arming
barrier, separate slow-peer backpressure, cancellation, hidden tab, disconnect,
lease restoration and single-test regression. Python tests validate 25 Hz START
and retain bounded parsing, firmware-marker upload protection and frozen reports.
`Test-FleetIntervalTrial.ps1` exercises concurrent request lifetimes, failure
while acquiring the second request, and cleanup after read errors, without radios.
Run the Windows tests with Windows PowerShell 5.1, the helper's supported runtime.
