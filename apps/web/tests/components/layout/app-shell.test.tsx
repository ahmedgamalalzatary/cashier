import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { AppShellHeaderView } from "../../../src/components/layout/app-shell";

type Node = ReactElement<{
  children?: ReactNode;
  onClick?: () => void;
  className?: string;
}>;

function elements(node: ReactNode): Node[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(elements);
  const element = node as Node;
  return [
    element,
    ...elements(
      (element.props as { children?: ReactNode }).children ?? null,
    ),
  ];
}

describe("app shell mobile header", () => {
  it("opens the drawer from the button", () => {
    const onOpen = vi.fn();
    const header = AppShellHeaderView({ navOpen: false, onOpen });
    const button = elements(header).find((el) => el.type === "button")!;
    button.props.onClick!();
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
