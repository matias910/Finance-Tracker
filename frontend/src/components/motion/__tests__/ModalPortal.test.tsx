import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TransactionFormModal } from "../../../features/transactions/TransactionFormModal";

describe("ModalPortal", () => {
  it("renders TransactionFormModal into document.body outside .motion-page-enter", () => {
    const { container } = render(
      <div className="motion-page-enter" data-testid="page-wrapper">
        <TransactionFormModal
          open={true}
          onClose={vi.fn()}
          accounts={[]}
          goals={[]}
          categories={{ expense: [], income: [] }}
          liveFxRate={null}
          editing={null}
          onSubmit={vi.fn().mockResolvedValue(undefined)}
          isSubmitting={false}
        />
      </div>,
    );

    const pageWrapper = container.querySelector('[data-testid="page-wrapper"]');
    const dialog = screen.getByRole("dialog");

    expect(pageWrapper).not.toBeNull();
    expect(dialog).toBeInTheDocument();
    expect(dialog.parentElement).toBe(document.body);
    expect(pageWrapper?.contains(dialog)).toBe(false);
  });
});
