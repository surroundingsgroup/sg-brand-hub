// Expense & Mileage Reimbursement — mirrors the Monday WorkForms form as a
// native hub submission. Files straight to the "Expense & Mileage
// Reimbursement" board (9612854736): a New Request item with the amount,
// description, date, expense type, the submitter (Person), Approval Status =
// "New Request", and the receipt uploaded to the Receipt column.

const MONDAY_API_URL = "https://api.monday.com/v2";
const MONDAY_FILE_URL = "https://api.monday.com/v2/file";

export const EXPENSE_BOARD_ID = "9612854736";
const NEW_REQUEST_GROUP = "new_group28028__1";

// Expense type labels, in the order they read best on the form (from the
// board's status0 column; the blank label is omitted).
export const EXPENSE_TYPES = [
  "Mileage",
  "Flight",
  "Uber/Lyft",
  "Food",
  "Vehicle Rental",
  "Stay",
  "Parking",
  "Travel Requirements",
  "Editing gear",
  "Gear Rental",
  "App",
  "Equipment",
  "Other",
] as const;

const COLS = {
  amount: "numbers",
  description: "text",
  date: "date_mksy7s4r",
  type: "status0",
  approval: "status",
  person: "people",
  files: "files",
  // "Receipt check" (long text, added 2026-12-08): what the receipt or route
  // says vs. what was claimed, plus policy flags, for Accounting.
  check: "long_text_mm9wz74w",
  // "Receipt" status (added 2026-12-09): Matches / Doesn't match / Lost
  // receipt / Check by eye, so Accounting can filter and sort.
  receipt: "color_mm9wss5c",
} as const;

function token() {
  const t = process.env.MONDAY_API_TOKEN;
  if (!t) throw new Error("MONDAY_API_TOKEN is not set");
  return t;
}

async function mondayFetch<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch(MONDAY_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token(), "API-Version": "2024-10" },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Monday API HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (body.errors?.length) throw new Error(`Monday API: ${body.errors.map((e) => e.message).join("; ")}`);
  if (!body.data) throw new Error("Monday API returned no data");
  return body.data;
}

export async function createExpenseItem(opts: {
  name: string;
  amount: number;
  description: string;
  date: string; // yyyy-mm-dd
  expenseType: string;
  personId?: string | null;
  check?: string | null;
  receiptStatus?: string | null;
}): Promise<{ id: string }> {
  const cols: Record<string, unknown> = {
    [COLS.amount]: String(opts.amount),
    [COLS.description]: opts.description,
    [COLS.date]: { date: opts.date },
    [COLS.type]: { label: opts.expenseType },
    [COLS.approval]: { label: "New Request" },
  };
  if (opts.check) cols[COLS.check] = { text: opts.check.slice(0, 2000) };
  if (opts.receiptStatus) cols[COLS.receipt] = { label: opts.receiptStatus };
  const pid = opts.personId ? Number(opts.personId) : NaN;
  if (Number.isFinite(pid)) cols[COLS.person] = { personsAndTeams: [{ id: pid, kind: "person" }] };

  const data = await mondayFetch<{ create_item: { id: string } }>(
    `mutation Create($boardId: ID!, $groupId: String!, $itemName: String!, $cv: JSON) {
      create_item(board_id: $boardId, group_id: $groupId, item_name: $itemName, column_values: $cv) { id }
    }`,
    { boardId: EXPENSE_BOARD_ID, groupId: NEW_REQUEST_GROUP, itemName: opts.name.slice(0, 255), cv: JSON.stringify(cols) }
  );
  return { id: data.create_item.id };
}

/** Upload a receipt file to the item's Receipt column (multipart file API). */
export async function uploadReceipt(itemId: string, file: File): Promise<void> {
  const form = new FormData();
  form.append(
    "query",
    `mutation ($file: File!) { add_file_to_column(item_id: ${itemId}, column_id: "${COLS.files}", file: $file) { id } }`
  );
  form.append("variables[file]", file, file.name || "receipt");
  const res = await fetch(MONDAY_FILE_URL, { method: "POST", headers: { Authorization: token() }, body: form });
  if (!res.ok) throw new Error(`Monday file upload HTTP ${res.status}`);
  const body = (await res.json()) as { errors?: Array<{ message: string }> };
  if (body.errors?.length) throw new Error(`Monday file: ${body.errors.map((e) => e.message).join("; ")}`);
}
