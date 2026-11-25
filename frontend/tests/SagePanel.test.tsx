import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  preferences: vi.fn(), routines: vi.fn(), start: vi.fn(), stream: vi.fn(), confirm: vi.fn(), end: vi.fn(),
  enqueue: vi.fn(), whenDone: vi.fn(), play: vi.fn(), start_: vi.fn(), stop: vi.fn(), release: vi.fn(), stopPlayback: vi.fn(), unlockPlayback: vi.fn(),
}));
vi.mock("../src/lib/sage-api", () => ({ SageApi: mocks }));
vi.mock("../src/hooks/useSageAudio", () => ({ useSageAudio: () => ({ ...mocks, start: mocks.start_, listening: false, speaking: false, micLevel: { current: 0 }, outputLevel: () => 0 }) }));
import { SagePanel } from "../src/components/domain/SagePanel";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.preferences.mockResolvedValue({ data: { configured: true, language: "EN", mode: "ON_DEMAND", speechRate: 0.9, checkInTimes: [], quietStart: "22:00", quietEnd: "07:00", memoryEnabled: false, memories: [], timezone: "Asia/Kolkata" } });
  mocks.routines.mockResolvedValue({ data: [] }); mocks.start.mockResolvedValue({ data: { id: "session-one" } });
  mocks.whenDone.mockResolvedValue(undefined); mocks.unlockPlayback.mockResolvedValue(undefined); mocks.end.mockResolvedValue({});
});
afterEach(cleanup);

async function typeAndSend(text: string) {
  await waitFor(() => expect(screen.getByRole("button", { name: "Tap to talk" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Type a message" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Type a message" }), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

describe("voice assistant talk screen", () => {
  it("streams a proposed action and confirms its server-issued action ID", async () => {
    const changed = vi.fn();
    mocks.stream.mockImplementation(async (_s: string, _r: string, _i: string, on: (e: unknown) => void) => {
      on({ type: "reply", reply: { text: "Shall I remind you to call Anika at eight tomorrow evening?", language: "EN", changed: false, pending: { id: "action-one", label: "Call Anika — tomorrow 8 pm" } } });
      on({ type: "audio", audio: btoa("mp3") }); on({ type: "done" });
    });
    mocks.confirm.mockResolvedValue({ data: { text: "Saved your reminder.", language: "EN", changed: true, audio: null } });
    render(<SagePanel onChanged={changed} />);
    await typeAndSend("Remind me tomorrow at eight pm to call Anika");
    expect(await screen.findByText("Shall I remind you to call Anika at eight tomorrow evening?")).toBeInTheDocument();
    expect(mocks.enqueue).toHaveBeenCalledOnce();
    const yes = await screen.findByRole("button", { name: "Yes" });
    expect(mocks.confirm).not.toHaveBeenCalled(); expect(changed).not.toHaveBeenCalled();
    fireEvent.click(yes);
    await screen.findByText("Saved your reminder.");
    expect(mocks.confirm).toHaveBeenCalledWith("session-one", expect.any(String), "action-one", true);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("shows a provider failure without inventing a successful reminder", async () => {
    mocks.stream.mockImplementation(async (_s: string, _r: string, _i: string, on: (e: unknown) => void) => { on({ type: "error", message: "The voice assistant could not complete that request." }); });
    render(<SagePanel onChanged={vi.fn()} />);
    await typeAndSend("A reminder please");
    expect(await screen.findByRole("alert")).toHaveTextContent("could not complete");
    expect(screen.queryByText("Saved your reminder.")).not.toBeInTheDocument();
  });

  it("offers one-tap suggestions on an empty conversation", async () => {
    mocks.stream.mockResolvedValue(undefined);
    render(<SagePanel onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "How is my heart rate?" }));
    await waitFor(() => expect(mocks.stream).toHaveBeenCalledWith("session-one", expect.any(String), "How is my heart rate?", expect.any(Function), expect.anything()));
  });
});
