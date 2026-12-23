export interface DepositSlip {
  reference_no: string | null;
  deposit_datetime: string | null;
}

function formatDepositDateTime(dateString: string | null | undefined): string {
  if (!dateString) return 'N/A';
  try {
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return 'N/A';
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return 'N/A';
  }
}

/** Format deposit slips for Excel. Multiple slips stay paired with "; ". */
export function formatDepositExportColumns(deposits?: DepositSlip[] | null): {
  referenceNo: string;
  dateOfDeposit: string;
} {
  if (!deposits || deposits.length === 0) {
    return { referenceNo: 'N/A', dateOfDeposit: 'N/A' };
  }

  return {
    referenceNo: deposits
      .map((d) => String(d.reference_no ?? '').trim() || 'N/A')
      .join('; '),
    dateOfDeposit: deposits
      .map((d) => formatDepositDateTime(d.deposit_datetime))
      .join('; '),
  };
}
