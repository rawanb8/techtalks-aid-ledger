import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BeneficiaryDirectory } from "../../../src/features/beneficiaries/BeneficiaryDirectory";
import {
  BeneficiaryDirectoryLink,
  takeDirectorySearchHint,
} from "../../../src/features/beneficiaries/BeneficiaryDirectoryLink";
import {
  readBeneficiaries,
  readReviewHouseholds,
  searchBeneficiaries,
  type DirectoryBeneficiary,
} from "../../../src/features/beneficiaries/directory-api";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  order: vi.fn(),
  range: vi.fn(),
  in: vi.fn(),
}));
vi.mock("../../../src/lib/supabase/browser", () => ({ getSupabaseBrowserClient: () => mocks }));
const records: DirectoryBeneficiary[] = [
  {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    family_name: "Synthetic Cedar",
    area: "Beirut",
    phone: null,
    status: "active",
  },
  {
    id: "aaaaaaaa-0000-4000-8000-000000000002",
    family_name: "Synthetic Elm",
    area: "Saida",
    phone: "+96170123456",
    status: "inactive",
  },
  {
    id: "aaaaaaaa-0000-4000-8000-000000000003",
    family_name: "Synthetic Pine",
    area: "Tripoli",
    phone: null,
    status: "duplicate",
  },
];
beforeEach(() => {
  vi.clearAllMocks();
  takeDirectorySearchHint();
  mocks.from.mockReturnValue(mocks);
  mocks.select.mockReturnValue(mocks);
  mocks.order.mockReturnValue(mocks);
  mocks.range.mockResolvedValue({ data: records, error: null });
});

describe("authorized beneficiary directory read model", () => {
  it("reads only directory fields, with deterministic pagination beyond the server row limit", async () => {
    mocks.range.mockResolvedValueOnce({
      data: Array.from({ length: 500 }, () => records[0]),
      error: null,
    });
    expect(await readBeneficiaries()).toHaveLength(503);
    expect(mocks.from).toHaveBeenCalledWith("beneficiaries");
    expect(mocks.select).toHaveBeenCalledWith("id, family_name, area, phone, status");
    expect(mocks.range.mock.calls).toEqual([
      [0, 499],
      [500, 999],
    ]);
  });
  it.each([
    null,
    {},
    [null],
    [{ ...records[0], id: "not-a-uuid" }],
    [{ ...records[0], family_name: null }],
    [{ ...records[0], area: "" }],
    [{ ...records[0], phone: 123 }],
    [{ ...records[0], status: "pending" }],
  ])("rejects malformed directory responses without exposing partial rows (%#)", async (data) => {
    mocks.range.mockResolvedValueOnce({ data, error: null });
    await expect(readBeneficiaries()).rejects.toThrow("Could not load beneficiaries");
  });
  it("returns only approved directory fields", async () => {
    mocks.range.mockResolvedValueOnce({
      data: [{ ...records[0], qr_token: "private", registered_by: "private" }],
      error: null,
    });
    expect(await readBeneficiaries()).toEqual([records[0]]);
  });
  it.each([
    [records[0], records[0]],
    [records[0], records[2]],
    [{ ...records[0], status: "pending" }, records[1]],
  ])(
    "rejects wrong or malformed household identities during review reconciliation (%#)",
    async (...rows) => {
      mocks.in.mockResolvedValueOnce({ data: rows, error: null });
      await expect(readReviewHouseholds([records[0].id, records[1].id])).rejects.toThrow(
        "Could not refresh household statuses",
      );
    },
  );
  it("reconciles the exact requested household set regardless of response order", async () => {
    mocks.in.mockResolvedValueOnce({ data: [records[1], records[0]], error: null });
    expect(await readReviewHouseholds([records[0].id, records[1].id])).toEqual([
      records[1],
      records[0],
    ]);
  });
  it("searches case-insensitive family names and exact UUIDs locally", () => {
    expect(searchBeneficiaries(records, " CEDAR ")).toEqual([records[0]]);
    expect(searchBeneficiaries(records, " Synthetic   Cedar ")).toEqual([records[0]]);
    expect(searchBeneficiaries(records, records[1].id.toUpperCase())).toEqual([records[1]]);
    expect(searchBeneficiaries(records, "no match")).toEqual([]);
    expect(searchBeneficiaries(records, "")).toEqual(records);
  });
  it("rejects denied reads and partial-page failures instead of displaying incomplete data", async () => {
    mocks.range
      .mockResolvedValueOnce({ data: Array.from({ length: 500 }, () => records[0]), error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    await expect(readBeneficiaries()).rejects.toThrow("Could not load beneficiaries");
  });
});

describe("beneficiary directory UI", () => {
  it("shows loading, optional phones and all statuses, and searches without requests or URLs", async () => {
    let resolve!: (value: unknown) => void;
    mocks.range.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(<BeneficiaryDirectory coordinatorId="aaaaaaaa-0000-4000-8000-000000000004" />);
    expect(screen.getByText("Loading...")).toBeVisible();
    await act(async () => {
      resolve({ data: records, error: null });
    });
    expect(await screen.findByText("Synthetic Cedar")).toBeVisible();
    for (const status of ["active", "inactive", "duplicate"])
      expect(screen.getByText(status, { exact: true })).toBeVisible();
    expect(screen.getAllByText("Not provided")).toHaveLength(2);
    expect(screen.getByText("+96170123456")).toBeVisible();
    const search = screen.getByRole("searchbox", { name: "Search beneficiaries" });
    fireEvent.change(search, { target: { value: "Elm" } });
    expect(screen.getByText("Synthetic Elm")).toBeVisible();
    expect(screen.queryByText("Synthetic Cedar")).toBeNull();
    fireEvent.change(search, { target: { value: records[2].id } });
    expect(screen.getByText("Synthetic Pine")).toBeVisible();
    fireEvent.change(search, { target: { value: "missing" } });
    expect(screen.getByText("No matching beneficiaries")).toBeVisible();
    expect(mocks.range).toHaveBeenCalledOnce();
  });
  it("hides phone information without a coordinator ID", async () => {
    render(<BeneficiaryDirectory />);
    expect(await screen.findByText("Synthetic Cedar")).toBeVisible();
    expect(mocks.select).toHaveBeenCalledWith("id, family_name, area, status");
    expect(screen.getByText("Synthetic Elm")).toBeVisible();
    expect(screen.queryByText("Phone", { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText("Not provided")).not.toBeInTheDocument();
    expect(screen.queryByText("+96170123456")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "View QR card" })).not.toBeInTheDocument();
  });
  it("shows empty and failed states and offers a manual refresh", async () => {
    mocks.range.mockResolvedValueOnce({ data: [], error: null });
    render(<BeneficiaryDirectory />);
    expect(await screen.findByText("No beneficiaries yet")).toBeVisible();
    mocks.range.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh beneficiaries" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load beneficiaries");
    fireEvent.click(screen.getByRole("button", { name: "Refresh beneficiaries" }));
    expect(await screen.findByText("Synthetic Cedar")).toBeVisible();
  });
  it("consumes a one-use in-memory recovery hint and refetches after re-entry", async () => {
    const link = render(
      <BeneficiaryDirectoryLink search="Cedar">Check beneficiaries</BeneficiaryDirectoryLink>,
    );
    const anchor = screen.getByRole("link", { name: "Check beneficiaries" });
    expect(anchor).toHaveAttribute("href", "/beneficiaries");
    // Exercise the hint without asking jsdom to perform document navigation.
    anchor.addEventListener("click", (event) => event.preventDefault(), { once: true });
    fireEvent.click(anchor);
    link.unmount();
    const directory = render(<BeneficiaryDirectory />);
    expect(await screen.findByText("Synthetic Cedar")).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("Cedar");
    expect(screen.getByText(/A similar family name alone does not prove/)).toBeVisible();
    expect(takeDirectorySearchHint()).toBe("");
    directory.unmount();
    mocks.range.mockResolvedValueOnce({
      data: [
        ...records,
        { ...records[0], id: "aaaaaaaa-0000-4000-8000-000000000004", family_name: "Newly saved" },
      ],
      error: null,
    });
    render(<BeneficiaryDirectory />);
    expect(await screen.findByText("Newly saved")).toBeVisible();
  });
});
