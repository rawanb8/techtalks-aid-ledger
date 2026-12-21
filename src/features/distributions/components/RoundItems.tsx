"use client";

import { useCallback, useId, useRef, useState, type FormEvent } from "react";
import type { RoundItem } from "../../../../supabase/functions/_shared/round-management";
import { roundManagementMessages } from "../../../../supabase/functions/_shared/round-management";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { LoadingState } from "../../../components/ui/LoadingState";
import { FormActions, FormCard } from "../../../components/ui/form/FormCard";
import { FormField, fieldDescribedBy } from "../../../components/ui/form/FormField";
import { Input } from "../../../components/ui/form/Input";
import {
  aidItemReadAdapter,
  mutateAidItem,
  validateAidItem,
  type AidItemReadAdapter,
  type AidItemSnapshot,
  type AidItemWriteResult,
} from "../aid-items";
import { refreshAidItemReads, refreshDistributionReads } from "../distribution-invalidation";
import { useDistributionRead } from "../use-distribution-reads";
import { DistributionReadFailure } from "./DistributionReadFailure";

/** The detail route is coordinator-only; reads and writes also enforce authorization. */
export function RoundItems({
  roundId,
  adapter = aidItemReadAdapter,
}: {
  roundId: string;
  adapter?: AidItemReadAdapter;
}) {
  const load = useCallback(
    async (signal: AbortSignal) => {
      const data = await adapter.load(roundId, signal);
      return data ? { status: "success" as const, data } : { status: "not-found" as const };
    },
    [adapter, roundId],
  );
  const result = useDistributionRead(adapter, load, "items");
  return (
    <section className="mt-8 space-y-4" aria-label="Aid items">
      <h2 className="text-lg font-semibold">Aid items</h2>
      {result.status === "loading" && <LoadingState layout="content" />}
      {result.status === "not-found" && <p>Round not available.</p>}
      {result.status === "error" && (
        <DistributionReadFailure message={result.error.message} onRetry={result.retry} />
      )}
      {result.status === "success" && result.data && <StoredItems snapshot={result.data} />}
    </section>
  );
}

function StoredItems({ snapshot: { round, items } }: { snapshot: AidItemSnapshot }) {
  const [editor, setEditor] = useState<"add" | RoundItem | null>(null);
  const [removing, setRemoving] = useState<RoundItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Exclude<
    AidItemWriteResult,
    { outcome: "confirmed" }
  > | null>(null);
  const locked = useRef(false);
  const editable = round.status === "planned";
  const available = editable && !busy && !failure && !editor && !removing;

  async function mutate(input: unknown) {
    if (locked.current || !editable || failure) return;
    locked.current = true;
    setBusy(true);
    const result = await mutateAidItem(input);
    if (result.outcome === "confirmed") {
      // An item mutation affects only this snapshot, which also rechecks round status.
      // Preserve the mounted assignment list and its already verified totals.
      refreshAidItemReads();
      return;
    }
    setFailure(result);
    setBusy(false);
    // Keep mutations locked until a fresh authorized snapshot replaces this editor.
  }

  return (
    <>
      {!editable && (
        <p className="text-sm text-ink-muted">
          Aid items are read-only after a round leaves the planned state.
        </p>
      )}
      {items.length === 0 ? (
        <p>No aid items yet.</p>
      ) : (
        <ul
          aria-label="Stored aid items"
          className="divide-y divide-line rounded-2xl border border-line"
        >
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0 break-words">
                <p className="font-semibold">{item.item_name}</p>
                <p className="text-sm text-ink-muted">{item.quantity_per_family} per household</p>
              </div>
              {available && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`Edit ${item.item_name}`}
                    onClick={() => setEditor(item)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${item.item_name}`}
                    onClick={() => setRemoving(item)}
                  >
                    Remove
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {available && (
        <Button variant="secondary" onClick={() => setEditor("add")}>
          Add aid item
        </Button>
      )}
      {failure ? (
        <div className="space-y-3">
          <Alert tone="warning">
            {failure.outcome === "unknown"
              ? "Aid-item outcome unknown."
              : roundManagementMessages[failure.code]}{" "}
            Reload stored round and item data before trying again.
          </Alert>
          <Button variant="secondary" onClick={refreshDistributionReads}>
            Reload aid items
          </Button>
        </div>
      ) : editor ? (
        <ItemForm
          key={editor === "add" ? "add" : editor.id}
          item={editor === "add" ? undefined : editor}
          items={items}
          busy={busy}
          onCancel={() => setEditor(null)}
          onSave={(name, quantity) =>
            void mutate({
              action: editor === "add" ? "create_item" : "update_item",
              round_id: round.id,
              ...(editor === "add" ? {} : { item_id: editor.id }),
              item_name: name,
              quantity_per_family: quantity,
            })
          }
        />
      ) : removing ? (
        <div className="space-y-3">
          <p>
            Remove {removing.item_name} from this round? Assignments and pickup history will be
            preserved.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              disabled={busy}
              onClick={() =>
                void mutate({ action: "delete_item", round_id: round.id, item_id: removing.id })
              }
            >
              {busy ? "Removing..." : "Confirm removal"}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setRemoving(null)}>
              Keep item
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function ItemForm({
  item,
  items,
  busy,
  onSave,
  onCancel,
}: {
  item?: RoundItem;
  items: readonly RoundItem[];
  busy: boolean;
  onSave: (name: string, quantity: number) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(item?.item_name ?? "");
  const [quantity, setQuantity] = useState(item ? String(item.quantity_per_family) : "");
  const [errors, setErrors] = useState<{ name?: string; quantity?: string }>({});
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const result = validateAidItem(name, quantity, items, item?.id);
    setErrors(result.errors);
    if (Object.keys(result.errors).length) {
      event.currentTarget
        .querySelector<HTMLInputElement>(
          `[name="${result.errors.name ? "item_name" : "quantity"}"]`,
        )
        ?.focus();
      return;
    }
    onSave(result.name, result.quantity);
  }
  return (
    <FormCard aria-label={item ? "Edit aid item" : "Add aid item"} onSubmit={submit} noValidate>
      <FormField id={`${id}-name`} label="Item name" required error={errors.name}>
        <Input
          id={`${id}-name`}
          name="item_name"
          value={name}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
          required
          invalid={!!errors.name}
          aria-describedby={fieldDescribedBy(`${id}-name`, { error: errors.name })}
        />
      </FormField>
      <FormField
        id={`${id}-quantity`}
        label="Quantity per household"
        required
        error={errors.quantity}
      >
        <Input
          id={`${id}-quantity`}
          name="quantity"
          type="number"
          min="1"
          max="2147483647"
          step="1"
          value={quantity}
          disabled={busy}
          onChange={(event) => setQuantity(event.target.value)}
          required
          invalid={!!errors.quantity}
          aria-describedby={fieldDescribedBy(`${id}-quantity`, { error: errors.quantity })}
        />
      </FormField>
      <FormActions>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : "Save aid item"}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          Cancel edit
        </Button>
      </FormActions>
    </FormCard>
  );
}
