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
  {
    id: "a",
    family_name: "Lantern household",
    area: "North",
    status: "active",
  },
  {
    id: "b",
    family_name: "Harbor household",
    area: "South",
    status: "active",
  },
];

it("authoritative mode requires explicit candidates and complete membership data", () => {
  render(
    <BeneficiaryAssignment
      round={round}
      assignedIds={[]}
      beneficiaries={beneficiaries}
      membershipIds={[]}
      membershipComplete
      onRefresh={() => undefined}
      mode="authoritative"
      onCancel={() => undefined}
      submitAssignments={vi.fn<SubmitAssignments>()}
    />,
  );
  expect(screen.getByRole("checkbox", { name: "Lantern household" })).toBeEnabled();
});

it("authoritative mode excludes all explicitly reported memberships", () => {
  render(
    <BeneficiaryAssignment
      round={round}
      assignedIds={[]}
      beneficiaries={beneficiaries}
      membershipIds={["a"]}
      membershipComplete
      onRefresh={() => undefined}
      mode="authoritative"
      onCancel={() => undefined}
      submitAssignments={vi.fn<SubmitAssignments>()}
    />,
  );
  expect(screen.getByRole("checkbox", { name: "Lantern household" })).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: "Harbor household" })).toBeEnabled();
});

it("refreshes authoritative reads only after confirmed assignment", async () => {
  const onRefresh = vi.fn();
  const submitAssignments = vi.fn<SubmitAssignments>().mockResolvedValue({
    status: "confirmed",
    acceptedIds: ["a"],
  });
  render(
    <BeneficiaryAssignment
      round={round}
      assignedIds={[]}
      beneficiaries={beneficiaries}
      membershipIds={[]}
      membershipComplete
      mode="authoritative"
      onRefresh={onRefresh}
      onCancel={() => undefined}
      submitAssignments={submitAssignments}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Lantern household" }));
  fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
  await screen.findByText(/1 household assignments confirmed/);
  expect(onRefresh).toHaveBeenCalledOnce();
});

it("does not refresh after rejected or unknown assignment outcomes", async () => {
  const onRefresh = vi.fn();
  const submitAssignments = vi
    .fn<SubmitAssignments>()
    .mockResolvedValueOnce({ status: "rejected", code: "FORBIDDEN" })
    .mockResolvedValueOnce({ status: "unknown" });
  const { rerender } = render(
    <BeneficiaryAssignment
      round={round}
      assignedIds={[]}
      beneficiaries={beneficiaries}
      membershipIds={[]}
      membershipComplete
      mode="authoritative"
      onRefresh={onRefresh}
      onCancel={() => undefined}
      submitAssignments={submitAssignments}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Lantern household" }));
  fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
  await screen.findByRole("alert");
  expect(onRefresh).not.toHaveBeenCalled();
  rerender(
    <BeneficiaryAssignment
      round={round}
      assignedIds={[]}
      beneficiaries={beneficiaries}
      membershipIds={[]}
      membershipComplete
      mode="authoritative"
      onRefresh={onRefresh}
      onCancel={() => undefined}
      submitAssignments={submitAssignments}
    />,
  );
  expect(onRefresh).not.toHaveBeenCalled();
});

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

  fireEvent.click(
    screen.getByRole("checkbox", {
      name: "Lantern household",
    }),
  );

  fireEvent.click(
    screen.getByRole("checkbox", {
      name: "Harbor household",
    }),
  );

  fireEvent.click(
    screen.getByRole("button", {
      name: "Review assignments",
    }),
  );

  return screen.getByRole("button", {
    name: "Confirm assignments",
  });
}

it("prevents repeated submissions and confirms the entire batch", async () => {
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

  expect(
    screen.getByRole("button", {
      name: "Back to selection",
    }),
  ).toBeDisabled();

  expect(screen.getByText(/Keep this page open/)).toBeVisible();

  await act(async () =>
    settle({
      status: "confirmed",
      acceptedIds: ["a", "b"],
    }),
  );

  expect(screen.getByText(/2 household assignments confirmed/)).toBeVisible();

  const selected = within(screen.getByRole("region", { name: "Selected household list" }));
  expect(selected.getByRole("status")).toHaveTextContent(
    "No households selected. Return to selection to choose households.",
  );
  expect(selected.queryByRole("listitem")).not.toBeInTheDocument();

  expect(submit).toHaveBeenCalledWith(["a", "b"]);
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(submit).toHaveBeenCalledTimes(1);
});

it("rejects the entire batch and preserves the selection", async () => {
  const submit = vi.fn<SubmitAssignments>().mockResolvedValueOnce({
    status: "rejected",
    code: "HOUSEHOLDS_NOT_ELIGIBLE",
    rejectedHouseholds: [
      {
        beneficiaryId: "b",
        reason: "household_inactive",
      },
    ],
  });

  fireEvent.click(review(submit));

  const alert = await screen.findByRole("alert");

  expect(alert).toHaveTextContent("No new assignments were saved");

  expect(alert).toHaveTextContent("Harbor household");

  expect(alert).toHaveTextContent("Household is inactive");

  const selected = screen.getByRole("region", {
    name: "Selected household list",
  });

  expect(within(selected).getAllByRole("listitem")).toHaveLength(2);

  expect(
    screen.getByRole("button", {
      name: "Confirm assignments",
    }),
  ).toBeDisabled();
});

it("treats incomplete confirmation as an unknown outcome", async () => {
  const submit = vi.fn<SubmitAssignments>().mockResolvedValueOnce({
    status: "confirmed",
    acceptedIds: ["a"],
  });

  fireEvent.click(review(submit));

  expect(await screen.findByRole("alert")).toHaveTextContent("The assignment outcome is unknown");

  const selected = screen.getByRole("region", {
    name: "Selected household list",
  });

  expect(within(selected).getAllByRole("listitem")).toHaveLength(2);

  expect(
    screen.getByRole("button", {
      name: "Confirm assignments",
    }),
  ).toBeDisabled();
});

it("allows explicit retry after rate limiting", async () => {
  const submit = vi
    .fn<SubmitAssignments>()
    .mockResolvedValueOnce({
      status: "rejected",
      code: "RATE_LIMITED",
    })
    .mockResolvedValueOnce({
      status: "confirmed",
      acceptedIds: ["a", "b"],
    });

  fireEvent.click(review(submit));

  expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests");

  fireEvent.click(
    screen.getByRole("button", {
      name: "Retry assignments",
    }),
  );

  expect(await screen.findByText(/2 household assignments confirmed/)).toBeVisible();

  expect(submit).toHaveBeenCalledTimes(2);
});

it("blocks retry after an unknown outcome", async () => {
  const submit = vi.fn<SubmitAssignments>().mockResolvedValueOnce({
    status: "unknown",
  });

  fireEvent.click(review(submit));

  expect(await screen.findByRole("alert")).toHaveTextContent("check stored assignments");

  const confirm = screen.getByRole("button", {
    name: "Confirm assignments",
  });

  expect(confirm).toBeDisabled();

  fireEvent.click(confirm);

  expect(submit).toHaveBeenCalledTimes(1);

  expect(
    screen.getByRole("button", {
      name: "Return to round",
    }),
  ).toBeEnabled();
});

it("does not expose private backend errors", async () => {
  const submit = vi
    .fn<SubmitAssignments>()
    .mockRejectedValueOnce(new Error("private database details"));

  fireEvent.click(review(submit));

  expect(await screen.findByRole("alert")).toHaveTextContent("The assignment outcome is unknown");

  expect(screen.queryByText(/private database details/)).not.toBeInTheDocument();

  expect(
    screen.getByRole("button", {
      name: "Confirm assignments",
    }),
  ).toBeDisabled();
});
