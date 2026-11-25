import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  preferences: vi.fn(), routines: vi.fn(), start: vi.fn(), turn: vi.fn(), confirm: vi.fn(), speech: vi.fn(), end: vi.fn(),
  play: vi.fn(), stop: vi.fn(), stopPlayback: vi.fn(), unlockPlayback: vi.fn(),
}));
vi.mock("../src/lib/sage-api", () => ({ SageApi: mocks }));
vi.mock("../src/hooks/useSageAudio", () => ({ useSageAudio: () => ({ ...mocks, listening: false, speaking: false, level: 0 }) }));
import { SagePanel } from "../src/components/domain/SagePanel";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.preferences.mockResolvedValue({ data: { configured: true, language: "EN", mode: "ON_DEMAND", speechRate: 0.9, checkInTimes: [], quietStart: "22:00", quietEnd: "07:00", memoryEnabled: false, memories: [], timezone: "Asia/Kolkata" } });
  mocks.routines.mockResolvedValue({ data: [] }); mocks.start.mockResolvedValue({ data: { id: "session-one" } });
  mocks.speech.mockResolvedValue(new Blob(["test"])); mocks.play.mockResolvedValue(undefined); mocks.unlockPlayback.mockResolvedValue(undefined); mocks.end.mockResolvedValue({});
});
afterEach(cleanup);
describe("voice assistant talk screen", () => {
  it("shows a proposed action and confirms its server-issued action ID", async () => {
    const changed = vi.fn();
    mocks.turn.mockResolvedValue({ data: { text: "Shall I remind you to call Anika at eight tomorrow evening?", language: "EN", changed: false, pending: { id: "action-one", label: "Call Anika — tomorrow 8 pm" } } });
    mocks.confirm.mockResolvedValue({ data: { text: "Saved your reminder.", language: "EN", changed: true } });
    render(<SagePanel onChanged={changed} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Tap to talk" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Type instead" }));
    fireEvent.change(screen.getByLabelText("Type instead"), { target: { value: "Remind me tomorrow at eight pm to call Anika" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const confirm = await screen.findByRole("button", { name: "Yes" });
    expect(mocks.confirm).not.toHaveBeenCalled(); expect(changed).not.toHaveBeenCalled();
    await waitFor(() => expect(confirm).toBeEnabled()); fireEvent.click(confirm);
    await screen.findByText("Saved your reminder.");
    expect(mocks.confirm).toHaveBeenCalledWith("session-one", expect.any(String), "action-one", true);
    expect(changed).toHaveBeenCalledOnce();
  });
  it("keeps a provider failure visible without inventing a successful reminder", async () => {
    mocks.turn.mockRejectedValue(new Error("Sage could not complete that request."));
    render(<SagePanel onChanged={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Tap to talk" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Type instead" }));
    fireEvent.change(screen.getByLabelText("Type instead"), { target: { value: "A reminder please" } }); fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not complete");
    expect(screen.queryByText("Saved your reminder.")).not.toBeInTheDocument();
  });
});
