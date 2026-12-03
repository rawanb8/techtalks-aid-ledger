import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BeneficiaryAssignment } from "../../src/features/distributions/components/BeneficiaryAssignment";
import type {
  AssignmentOutcome,
  SubmitAssignments,
} from "../../src/features/distributions/assignment-submission";
import type {
  DemoBeneficiary,
  DistributionRoundPreview,
} from "../../src/features/distributions/types";

const round: DistributionRoundPreview = {
  id: "round-fixture",
  name: "Winter round",
  distribution_date: "2026-12-10",
  status: "active",
  assigned: 2,
  completed: 1,
};
const beneficiaries: DemoBeneficiary[] = [
  { id: "a", family_name: "Lantern household", area: "North", status: "active" },
  { id: "b", family_name: "Harbor household", area: "South", status: "active" },
];

function review(submitAssignments: SubmitAssignments) {
  render(
    <BeneficiaryAssignment
      round={round}
      assignedIds={[]}
      beneficiaries={beneficiaries}
      onCancel={() => undefined}
      submitAssignments={submitAssignments}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Lantern household" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Harbor household" }));
  fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
  return screen.getByRole("button", { name: "Confirm assignments" });
}

it("announces progress, prevents repeats and clears only confirmed ids", async () => {
  let settle!: (value: AssignmentOutcome) => void;
  const submit = vi.fn<SubmitAssignments>().mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        settle = resolve;
      }),
  );
  const confirm = review(submit);
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(confirm).toBeDisabled();
  expect(screen.getByRole("button", { name: "Back to selection" })).toBeDisabled();
  expect(screen.getByText(/Keep this page open/)).toBeVisible();

  await act(async () =>
    settle({ status: "confirmed", acceptedIds: ["a"], rejectedIds: ["b"], canRetryRejected: true }),
  );
  const selected = screen.getByRole("region", { name: "Selected household list" });
  expect(screen.getByText(/1 confirmed. 1 rejected./)).toBeVisible();
  expect(within(selected).queryByText("Lantern household")).not.toBeInTheDocument();
  expect(within(selected).getByText("Harbor household")).toBeVisible();

  submit.mockResolvedValueOnce({
    status: "confirmed",
    acceptedIds: ["b"],
    rejectedIds: [],
    canRetryRejected: false,
  });
  fireEvent.click(screen.getByRole("button", { name: "Retry assignments" }));
  expect(await screen.findByText("1 confirmed. 0 rejected.")).toBeVisible();
  expect(submit).toHaveBeenLastCalledWith(["b"]);
  expect(within(selected).queryByText("Harbor household")).not.toBeInTheDocument();
});

it("retains selection on failure and locks further requests after an uncertain outcome", async () => {
  const submit = vi
    .fn<SubmitAssignments>()
    .mockResolvedValueOnce({ status: "failed", canRetry: true })
    .mockRejectedValueOnce(new Error("private database details"));
  fireEvent.click(review(submit));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your selection is still available");
  const selected = screen.getByRole("region", { name: "Selected household list" });
  expect(within(selected).getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Retry assignments" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("check stored assignments");
  expect(within(selected).getAllByRole("listitem")).toHaveLength(2);
  const confirm = screen.getByRole("button", { name: "Confirm assignments" });
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(submit).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/private database/)).not.toBeInTheDocument();
});
