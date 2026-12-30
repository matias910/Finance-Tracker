import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { SegmentedControl } from "../SegmentedControl";

function ControlledExample({ onChange }: { onChange?: (v: "wallet" | "list") => void }) {
  const [val, setVal] = useState<"wallet" | "list">("wallet");
  return (
    <SegmentedControl
      role="tablist"
      ariaLabel="View mode"
      value={val}
      onChange={(next) => {
        setVal(next);
        onChange?.(next);
      }}
      options={[
        { value: "wallet", label: "Wallet" },
        { value: "list", label: "List" },
      ]}
    />
  );
}

describe("SegmentedControl", () => {
  it("switches active option on click and updates aria-selected cleanly", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ControlledExample onChange={onChange} />);

    const walletTab = screen.getByRole("tab", { name: "Wallet" });
    const listTab = screen.getByRole("tab", { name: "List" });

    expect(walletTab).toHaveAttribute("aria-selected", "true");
    expect(listTab).toHaveAttribute("aria-selected", "false");

    await user.click(listTab);
    expect(onChange).toHaveBeenCalledWith("list");
    expect(listTab).toHaveAttribute("aria-selected", "true");
    expect(walletTab).toHaveAttribute("aria-selected", "false");
  });

  it("supports group role with aria-pressed and renders gliding thumb when measured", () => {
    const onChange = vi.fn();
    const { container } = render(
      <SegmentedControl
        role="group"
        ariaLabel="Layout"
        value="statement"
        onChange={onChange}
        options={[
          { value: "statement", label: "Statement" },
          { value: "table", label: "Table" },
        ]}
      />,
    );

    const group = screen.getByRole("group", { name: "Layout" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Statement" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Table" })).toHaveAttribute("aria-pressed", "false");
    expect(container.querySelector(".glass-segment-track")).toBeInTheDocument();
  });
});
