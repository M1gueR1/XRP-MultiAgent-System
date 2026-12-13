# XRP Multi-Agent System

Connect, program, and test multiple XRP robots from one laptop over Bluetooth Low Energy (BLE) or USB. XRPWeb provides a shared editor, independent robot sessions and terminals, and a local message coordinator.

**Project author: Miguel Santiago Roa Vallejo.** Developed for Cornell University as a continuation of his Summer 2026 internship, building on the XRP Emotion System. The multi-agent work explores coordinated robot control for applications such as RoboCup and classroom demos.

## What you can do

- **Manage several XRPs in one IDE.** Connect robots independently, rename them, and switch which robot owns the IDE file tree and standard Save, Run, and Stop controls.
- **Open a dedicated terminal for each XRP.** Select **Open terminal** on each robot card to see its output in a separate dashboard widget. Keep both terminals visible to watch readiness messages and debug one robot while another runs.
- **Run Python or Blockly on selected robots.** Turn on **Program All XRPs at Once** in Multi-Agent Lab to choose the current XRP, all connected XRPs, or a subset when you run the open program. Use **Preferred programs** to choose a different saved program for each robot and launch them together.
- **Exchange messages through the laptop.** Send to an individual robot, broadcast to the fleet, or relay robot-to-robot messages while preserving the original sender ID.
- **Measure communication and motion.** The **Team Message Log** separates test results from live traffic and exports CSV or JSON. Built-in tests cover RTT, sustained reception, and motor commands.
- **Recover Bluetooth sessions.** The IDE shows connection progress with a 5×5 energy-collection minigame. **Prepare for Bluetooth** preloads the multi-agent library over USB. **Repair connection** guides USB recovery when Bluetooth initialization stalls, with a verified autorun backup before changes and a fresh Bluetooth chooser at the end. The Bluetooth file reader verifies integrity before opening an editor and shows a centered progress indicator while it reads.

## Quick start

Use Node.js and npm, an XRP running XRP MicroPython firmware, and Chrome or Edge with Web Bluetooth or Web Serial available. Use a USB data cable for each robot you want to connect over USB. BLE tests can run with USB cables providing power while the IDE uses Bluetooth for data.

```bash
cd XRPWeb
npm ci
npm run dev
```

Open the URL Vite prints, usually `http://localhost:3000`. Web Bluetooth and Web Serial require a secure context such as localhost or HTTPS.

1. Open **Dashboard → Multi-Agent Lab**. Add the widget from the dashboard if it is hidden.
2. Select **Add XRP by Bluetooth** or **Add XRP by USB** for each robot. Choose a different device or serial port each time and wait for its card to show `connected`.
3. Use **Rename** to give each robot a recognizable alias, **Open this XRP in IDE** to work with its files, and **Open terminal** to create its dedicated terminal widget.
4. For messaging, prepare [MultiAgentLib](XRP_MicroPython/MultiAgentLib) in `/lib/MultiAgentLib` on each XRP. On a USB-connected robot, **Prepare for Bluetooth** can install and verify the bundle before you switch transports. Run a multi-agent application to start the messaging session. The normal IDE file and terminal features use the firmware REPL and work before an application is running.

## How communication works

```text
XRP A ── BLE or USB ──┐
                      ├── XRPWeb coordinator and router
XRP B ── BLE or USB ──┘
```

The laptop keeps independent sessions and routes application traffic locally. A message from XRP A to XRP B travels through the laptop, which preserves A's logical ID. Importing `MultiAgentLib` alone does not start Bluetooth or change `/main.py`. An application starts its messaging session explicitly and polls for incoming data.

[RobotFleetManager](XRPWeb/src/multiagent/fleet/RobotFleetManager.ts) owns routing and fleet state. [RobotSession](XRPWeb/src/multiagent/fleet/RobotSession.ts) handles message scheduling, expiry, and optional acknowledgments. On the robot, `MultiAgentLib` decodes and dispatches messages. The [wire protocol](docs/multiagent/PROTOCOL_V1.md) uses XPP framing around a multi-agent header with source, destination, sequence, topic, and TTL. The browser prefers the dedicated binary BLE DATA characteristic where available. BLE UART and USB serial provide other paths for supported sessions.

For a first messaging example, open [multiagent_team_channels_demo.py](XRP_MicroPython/XRPExamples/multiagent_team_channels_demo.py) on both robots and run it on each. Every robot publishes a counter on the `heartbeat` channel and prints the latest value it receives from another robot. Compare the two dedicated terminals to see the sender IDs and values.

## Communication tests

Open **Multi-Agent Lab → Team Message Log**. Run the receiver for the test you choose and wait for its readiness message. Use a clear area for motion tests and check that the wheels stop with the drive wheels raised before running on the floor.

| Test | What it measures or demonstrates | Robot program |
| --- | --- | --- |
| **Test message** and **RTT diagnostic** | Manual pings and a repeatable one-robot Bluetooth ping series. Exports round-trip times and transport diagnostics as CSV. | [rtt_single_robot.py](XRP_MicroPython/XRPExamples/rtt_single_robot.py) |
| **30 Hz test** | Synthetic laptop-to-robot reception at 5, 10, or 30 Hz for 60 seconds over BLE. | [ble_30hz_receiver.py](XRP_MicroPython/XRPExamples/ble_30hz_receiver.py) in its default mode |
| **Two-XRP 25 Hz test** and **Two-XRP 25 Hz test · USB** | Concurrent synthetic reception at 25 Hz per XRP for 60 seconds, over BLE or USB respectively. | `ble_30hz_receiver.py` in default mode on both |
| **Two-XRP command test** | A one-shot BLE test. One robot moves forward briefly and the other prints the test number to its terminal. | [dual_command_receiver.py](XRP_MicroPython/XRPExamples/dual_command_receiver.py) on both, with `ENABLE_MOTORS = True` on the moving robot |
| **25 Hz drive test** and **Two-XRP 25 Hz drive test** | Sustained BLE commands at 25 Hz. The single test uses one drive robot. The dual test pairs a drive robot with a simulated actuator. | `ble_30hz_receiver.py` with `ENABLE_DRIVE_TEST = True` on the drive robot and `SIMULATE_DRIVE_TEST = True` on the simulated robot, when applicable |
| **Two-XRP 25 Hz motion · USB** and **Two-XRP 25 Hz motion · Bluetooth** | Both robots execute five timed forward-and-reverse cycles. The result records reception and application per robot. A local watchdog stops motion if commands stop arriving in time. | `ble_30hz_receiver.py` with `ENABLE_DUAL_MOTION_TEST = True` on both |

### Reproduce the dual Bluetooth result

1. Load the complete `ble_30hz_receiver.py` from this checkout onto both XRPs. Leave all three motion flags `False`. If you upload by USB, close the IDE's USB sessions before running over BLE.
2. Connect both XRPs by Bluetooth. Use **Run in this XRP** on each and wait for `RATE_TEST_READY`. Use the receiver bundled with the checkout. It reports revision `11` in this version.
3. On the Windows 11 test setup, run [run-xrp-ble-fleet.cmd](tools/windows-bluetooth/run-xrp-ble-fleet.cmd). Wait for `BOTH_15MS_READY` and keep the utility running during the test. It requests and observes a temporary connection profile for both robots.
4. Open **Two-XRP 25 Hz test**, confirm 15 ms for both connections, and select **Start both · 60 seconds**. Wait for the final receiver reports, then export **trials JSON**.

The IDE schedules 1,500 messages per robot. Read each robot's **In 60 s** count and divide by 60 for the received rate. Also check omissions and the P95 and maximum gaps between arrivals. A browser write records a completed transport operation. The robot's own counter measures reception, and motor tests separately count commands applied. RTT measures the laptop → robot → laptop round trip of a matched ping and pong.

### Observed results

| Measurement | Result |
| --- | --- |
| Two-XRP BLE reception, 60 s, 15 ms interval observed on both connections | `XRP-724e7` received 1,499/1,500 (**24.98 Hz**). `XRP-f6a2a` received 1,500/1,500 (**25.00 Hz**). |
| Single-XRP BLE RTT, 30 samples per condition | Mean RTT went from **142.68 ms** with the normal Windows connection profile to **88.20 ms** during the observed 15 ms profile. |
| Single-XRP BLE motor-command test, 60 s | The XRP applied 1,494/1,500 commands (**24.90 Hz**). |

These figures describe the tested hardware, firmware, and connection settings. The dual reception result covers laptop-to-robot traffic. Robot-to-robot relaying and larger fleets need their own performance measurements.

## Repository map

| Path | Contents |
| --- | --- |
| [XRPWeb/](XRPWeb/) | React and TypeScript IDE, multi-agent dashboard, fleet manager, and test controls |
| [XRP_MicroPython/MultiAgentLib/](XRP_MicroPython/MultiAgentLib/) | Robot-side protocol, USB/BLE transport, diagnostics, and application API |
| [XRP_MicroPython/XRPExamples/](XRP_MicroPython/XRPExamples/) | Robot receivers, communication demos, and diagnostics |
| [tools/windows-bluetooth/](tools/windows-bluetooth/) | Windows utilities and tests for temporary BLE interval requests |
| [docs/](docs/) | Architecture, physical test procedures, and experiment notes |

From `XRPWeb/`, run `npm run test -- --run` for frontend tests and `npm run build` for the TypeScript and production bundle checks.

## Further reading

- [Architecture](docs/multiagent/ARCHITECTURE.md), [communication audit](docs/multiagent/CURRENT_COMMUNICATION_AUDIT.md), and [message scheduling](docs/multiagent/QOS_AND_SCHEDULING.md)
- [Bluetooth IDE test procedure](docs/multiagent/BLUETOOTH_MULTI_ROBOT_IDE_TEST.md) and [USB IDE test procedure](docs/multiagent/USB_MULTI_ROBOT_TEST.md)
- [Dual 25 Hz procedure](docs/DUAL_XRP_25HZ_TEST.md), [RTT procedure](docs/SINGLE_XRP_RTT_TEST.md), and [Windows BLE interval utility](docs/WINDOWS_BLE_INTERVAL_PROBE.md)
- [BLE DATA write-without-response experiment](docs/BLE_DATA_WITHOUT_RESPONSE_UPDATE.md), [physical test plan](docs/multiagent/PHYSICAL_TEST_PLAN.md), and [troubleshooting](docs/multiagent/TROUBLESHOOTING.md)
- [Project handoff in Spanish](agente.md) with commit history, Bluetooth fixes, test evidence, and follow-up work
