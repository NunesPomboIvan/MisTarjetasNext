import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavTransitionProvider, useNavTransition } from "@/components/shared/nav-transition";

const push = vi.fn();
const router = { push, back: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));

function Go() {
  const nav = useNavTransition();
  return <button onClick={() => nav.push("/tarjetas")}>ir</button>;
}

const skipTransition = vi.fn();
let callback: (() => Promise<void>) | null = null;

describe("NavTransitionProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    push.mockClear();
    callback = null;
    window.matchMedia = (() => ({ matches: false })) as unknown as typeof window.matchMedia;
    document.startViewTransition = ((cb: () => Promise<void>) => {
      callback = cb;
      return { skipTransition, ready: Promise.resolve(), finished: new Promise(() => {}) };
    }) as unknown as typeof document.startViewTransition;
    render(<NavTransitionProvider><Go /></NavTransitionProvider>);
    fireEvent.click(screen.getByText("ir"));
  });
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, "startViewTransition");
  });

  it("navega una sola vez cuando arranca la animación", () => {
    expect(push).not.toHaveBeenCalled();
    act(() => void callback!());
    act(() => void vi.advanceTimersByTime(2000));
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("si la animación no arranca, navega igual y no repite si arranca tarde", async () => {
    act(() => void vi.advanceTimersByTime(400));
    expect(push).toHaveBeenCalledTimes(1);
    await act(() => callback!());
    expect(push).toHaveBeenCalledTimes(1);
  });
});
