import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { AutoApprovalSwitch } from "./AutoApprovalSwitch";

describe("AutoApprovalSwitch", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("loads settings, displays confidence threshold, and saves updated threshold", async () => {
    vi.spyOn(api, "getAutoApproval").mockResolvedValue({ enabled: true, min_confidence: 0.85 });
    const setSpy = vi
      .spyOn(api, "setAutoApproval")
      .mockResolvedValue({ enabled: true, min_confidence: 0.72 });

    render(<AutoApprovalSwitch refreshTick={0} />);

    expect(await screen.findByText(/уверенность модели от 85%/i)).toBeTruthy();

    const numberInput = screen.getByLabelText("Порог уверенности ИИ") as HTMLInputElement;
    expect(numberInput.value).toBe("85");

    const saveBtn = screen.getByRole("button", { name: "Сохранить" }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(numberInput, { target: { value: "72" } });
    expect(saveBtn.disabled).toBe(false);

    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(setSpy).toHaveBeenCalledWith({ min_confidence: 0.72 }, undefined);
    });
    expect(await screen.findByText(/Порог сохранён \(72%\)/i)).toBeTruthy();
  });

  it("toggles enabled state without overwriting threshold and validates out-of-range input", async () => {
    vi.spyOn(api, "getAutoApproval").mockResolvedValue({ enabled: true, min_confidence: 0.9 });
    const setSpy = vi
      .spyOn(api, "setAutoApproval")
      .mockResolvedValue({ enabled: false, min_confidence: 0.9 });

    render(<AutoApprovalSwitch refreshTick={0} organizerId={2} />);

    const numberInput = (await screen.findByLabelText("Порог уверенности ИИ")) as HTMLInputElement;
    const saveBtn = screen.getByRole("button", { name: "Сохранить" }) as HTMLButtonElement;

    fireEvent.change(numberInput, { target: { value: "150" } });
    expect(saveBtn.disabled).toBe(true);
    expect(screen.getByText(/Введите целое число от 0 до 100/i)).toBeTruthy();

    const toggleSwitch = screen.getByRole("switch");
    fireEvent.click(toggleSwitch);

    await waitFor(() => {
      expect(setSpy).toHaveBeenCalledWith({ enabled: false }, 2);
    });
    expect(await screen.findByText(/Решение принимает сотрудник/i)).toBeTruthy();
  });
});
