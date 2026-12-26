export interface DepositSlip {
  reference_no?: string | null;
  dateofdeposit?: string | null;
  timeofdeposit?: string | null;
  /** Legacy combined value used only until the split columns are available. */
  deposit_datetime?: string | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function extractDepositDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

export function extractDepositTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = String(value).trim();
  const timeOnly = raw.match(/^(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (timeOnly && !raw.includes('-')) {
    return `${timeOnly[1]}:${timeOnly[2]}:${timeOnly[3] ?? '00'}`;
  }
  const dateTime = raw.match(/(?:T|\s)(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!dateTime) return null;
  return `${dateTime[1]}:${dateTime[2]}:${dateTime[3] ?? '00'}`;
}

export function resolveDepositDate(slip?: DepositSlip | null): string | null {
  return extractDepositDate(slip?.dateofdeposit) || extractDepositDate(slip?.deposit_datetime);
}

export function resolveDepositTime(slip?: DepositSlip | null): string | null {
  return extractDepositTime(slip?.timeofdeposit) || extractDepositTime(slip?.deposit_datetime);
}

export function formatDateOfDeposit(
  slip?: DepositSlip | null,
  emptyValue = 'N/A'
): string {
  const date = resolveDepositDate(slip);
  if (!date) return emptyValue;
  const [year, month, day] = date.split('-');
  const monthIdx = parseInt(month, 10) - 1;
  return `${MONTHS[monthIdx] ?? month} ${parseInt(day, 10)}, ${year}`;
}

export function formatTimeOfDeposit(
  slip?: DepositSlip | null,
  emptyValue = 'N/A'
): string {
  return resolveDepositTime(slip) || emptyValue;
}

/** Format deposit slips for Excel. Multiple slips stay paired with "; ". */
export function formatDepositExportColumns(deposits?: DepositSlip[] | null): {
  referenceNo: string;
  dateOfDeposit: string;
  timeOfDeposit: string;
} {
  if (!deposits || deposits.length === 0) {
    return { referenceNo: 'N/A', dateOfDeposit: 'N/A', timeOfDeposit: 'N/A' };
  }

  return {
    referenceNo: deposits
      .map((d) => String(d.reference_no ?? '').trim() || 'N/A')
      .join('; '),
    dateOfDeposit: deposits
      .map((d) => formatDateOfDeposit(d))
      .join('; '),
    timeOfDeposit: deposits
      .map((d) => formatTimeOfDeposit(d))
      .join('; '),
  };
}
