import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { FleetSnapshot, RobotFleetManager } from "@/multiagent";
import { runDualRateTest, type DualRateResult } from "@/multiagent/benchmark/DualRateTest";
import DualRateTestPanel from "../DualRateTestPanel";
vi.mock("@/multiagent/benchmark/DualRateTest", () => ({ runDualRateTest: vi.fn() }));
vi.mock("file-saver", () => ({ saveAs: vi.fn() }));
it("requires two BLE sessions and confirmation for both, and displays each result separately", async () => {
  const fleet = {} as RobotFleetManager, busy = vi.fn();
  const one = { sessionId: "a", robotId: 1, alias: "XRP A", state: "ready", runtimeChannel: "ble-uart" };
  const snapshot = { sessions: [one] } as unknown as FleetSnapshot;
  const { rerender } = render(<DualRateTestPanel snapshot={snapshot} fleet={fleet} busy={false} onBusyChange={busy} />);
  expect(screen.getByRole("button", { name: "Two-XRP 25 Hz test" })).toBeDisabled();
  const two = { ...one, sessionId: "b", robotId: 2, alias: "XRP B" };
  rerender(<DualRateTestPanel snapshot={{ sessions: [one, two] } as unknown as FleetSnapshot} fleet={fleet} busy={false} onBusyChange={busy} />);
  fireEvent.click(screen.getByRole("button", { name: "Two-XRP 25 Hz test" }));
  const start = screen.getByRole("button", { name: "Start both · 60 seconds" });
  expect(start).toBeDisabled();
  vi.mocked(runDualRateTest).mockResolvedValue({ status: "complete", errors: [], robots: [1, 2].map((id) => ({
    sessionId: String(id), robotName: `Robot ${id}`, status: "complete", summary: { written: id * 500, receiverHzOverScheduledWindow: id * 8,
      expiredBeforeSend: 0, skippedBackpressure: 0, skippedReceiverBackpressure: 0, skippedTimer: 0 },
    receiver: { withinWindow: id * 500, maxGapMs: 50, p95GapMs: 40 },
  })) } as unknown as DualRateResult);
  fireEvent.click(screen.getByRole("checkbox", { name: "15 ms confirmed for BOTH connections in Windows" }));
  fireEvent.click(start);
  await waitFor(() => expect(screen.getByRole("cell", { name: /Robot 1/ })).toBeInTheDocument());
  expect(screen.getByRole("cell", { name: /Robot 2/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Export trials JSON" })).toBeEnabled();
  expect(screen.getByRole("checkbox", { name: "15 ms confirmed for BOTH connections in Windows" })).not.toBeChecked();
  expect(busy.mock.calls).toEqual([[true], [false]]);
});

it("offers the USB movement test for two USB sessions and starts only after confirming the test area", async () => {
  const fleet = {} as RobotFleetManager;
  const sessions = [1, 2].map((robotId) => ({ sessionId: String(robotId), robotId, alias: `XRP ${robotId}`,
    state: "ready", runtimeChannel: "usb" }));
  vi.mocked(runDualRateTest).mockClear().mockResolvedValue({
    kind: "physical-dual-xrp-motion", motionTransport: "usb", status: "complete", errors: [], robots: [],
  } as unknown as DualRateResult);
  render(<DualRateTestPanel snapshot={{ sessions } as unknown as FleetSnapshot} fleet={fleet} busy={false} onBusyChange={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Two-XRP 25 Hz motion · Bluetooth" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Two-XRP 25 Hz motion · USB" }));
  const start = screen.getByRole("button", { name: "Start both · 21 seconds" });
  expect(start).toBeDisabled();
  expect(screen.queryByRole("checkbox", { name: /15 ms/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: /slack in their data cables/ }));
  fireEvent.click(start);
  await waitFor(() => expect(runDualRateTest).toHaveBeenCalledWith(fleet, expect.objectContaining({
    motionTransport: "usb", intervalConfirmed: false,
  })));
  expect(await screen.findByRole("button", { name: "Export trials JSON" })).toBeEnabled();
});

it("offers USB reception without a motor or Bluetooth confirmation", async () => {
  const fleet = {} as RobotFleetManager;
  const sessions = [1, 2].map((robotId) => ({ sessionId: String(robotId), robotId, alias: `XRP ${robotId}`,
    state: "ready", runtimeChannel: "usb" }));
  vi.mocked(runDualRateTest).mockClear().mockResolvedValue({
    kind: "physical-dual-xrp-synthetic-load", syntheticTransport: "usb", status: "complete", errors: [], robots: [],
  } as unknown as DualRateResult);
  render(<DualRateTestPanel snapshot={{ sessions } as unknown as FleetSnapshot} fleet={fleet} busy={false} onBusyChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Two-XRP 25 Hz test · USB" }));
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(screen.getByText(/This test leaves the motors idle/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Start both · 60 seconds" }));
  await waitFor(() => expect(runDualRateTest).toHaveBeenCalledWith(fleet, expect.objectContaining({
    usbSynthetic: true, intervalConfirmed: false,
  })));
  expect(await screen.findByRole("button", { name: "Export trials JSON" })).toBeEnabled();
});
