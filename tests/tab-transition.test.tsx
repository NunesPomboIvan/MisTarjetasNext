import { beforeEach, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { TabTransition } from "@/components/shared/tab-transition";

let pathname = "/presupuesto";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));

const animate = vi.fn<(frames: unknown) => unknown>(() => ({ cancel: vi.fn() }));
beforeEach(() => {
  animate.mockClear();
  Element.prototype.animate = animate as never;
});

it("entra desde el lado de la solapa tocada y no anima dentro de la misma", () => {
  pathname = "/presupuesto";
  const ui = () => <TabTransition>hola</TabTransition>;
  const { rerender } = render(ui());
  expect(animate).not.toHaveBeenCalled();

  pathname = "/tarjetas";
  rerender(ui());
  expect(animate.mock.lastCall?.[0]).toMatchObject([{ transform: "translateX(56px)" }, {}]);

  pathname = "/cards/abc";
  rerender(ui());
  expect(animate).toHaveBeenCalledTimes(1);

  pathname = "/presupuesto";
  rerender(ui());
  expect(animate.mock.lastCall?.[0]).toMatchObject([{ transform: "translateX(-56px)" }, {}]);
});
