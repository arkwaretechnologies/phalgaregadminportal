import type { SupabaseClient } from '@supabase/supabase-js';
import type { DepositSlip } from '@/lib/deposit-export';

const REGID_IN_CHUNK = 120;
const PAGE_SIZE = 1000;
const SPLIT_SELECT = 'regid, reference_no, dateofdeposit, timeofdeposit';
const LEGACY_SELECT = 'regid, reference_no, deposit_datetime';

function isMissingColumnError(error: { message?: string; code?: string } | null): boolean {
  const message = String(error?.message ?? '').toLowerCase();
  return (
    error?.code === '42703' ||
    error?.code === 'PGRST204' ||
    message.includes('dateofdeposit') ||
    message.includes('timeofdeposit') ||
    message.includes('does not exist')
  );
}

async function fetchDepositPage(
  client: SupabaseClient,
  select: string,
  queryBuilder: (query: any) => any
): Promise<{ data: any[]; error: any }> {
  const allData: any[] = [];
  let from = 0;
  let hasMore = true;

  while (hasMore) {
    let query = client.from('regdep').select(select);
    query = queryBuilder(query);
    query = query.range(from, from + PAGE_SIZE - 1);

    const { data, error } = await query;
    if (error) {
      return { data: [], error };
    }

    if (data && data.length > 0) {
      allData.push(...data);
      from += PAGE_SIZE;
      hasMore = data.length === PAGE_SIZE;
    } else {
      hasMore = false;
    }
  }

  return { data: allData, error: null };
}

function toDepositSlip(row: any): DepositSlip {
  return {
    reference_no: row.reference_no ?? null,
    dateofdeposit: row.dateofdeposit ?? null,
    timeofdeposit: row.timeofdeposit ?? null,
    deposit_datetime: row.deposit_datetime ?? null,
  };
}

/** Load deposit slips for the given registrations, grouped by regid. */
export async function fetchDepositsByRegids(
  client: SupabaseClient,
  regids: string[],
  confcode?: string | null
): Promise<Map<string, DepositSlip[]>> {
  const depositsByRegid = new Map<string, DepositSlip[]>();
  const uniqueRegids = Array.from(
    new Set(regids.map((id) => String(id ?? '').trim()).filter(Boolean))
  );

  if (uniqueRegids.length === 0) {
    return depositsByRegid;
  }

  let select = SPLIT_SELECT;

  for (let i = 0; i < uniqueRegids.length; i += REGID_IN_CHUNK) {
    const chunk = uniqueRegids.slice(i, i + REGID_IN_CHUNK);
    const buildQuery = (query: any) => {
      let q = query.in('regid', chunk).order('regid', { ascending: true });
      if (confcode) {
        q = q.eq('confcode', confcode);
      }
      return q;
    };

    let { data, error } = await fetchDepositPage(client, select, buildQuery);
    if (error && select === SPLIT_SELECT && isMissingColumnError(error)) {
      select = LEGACY_SELECT;
      ({ data, error } = await fetchDepositPage(client, select, buildQuery));
    }

    if (error) {
      console.error('Error fetching deposit slips for report export:', error);
      continue;
    }

    for (const row of data || []) {
      const regid = String(row?.regid ?? '').trim();
      if (!regid) continue;
      const list = depositsByRegid.get(regid) || [];
      list.push(toDepositSlip(row));
      depositsByRegid.set(regid, list);
    }
  }

  return depositsByRegid;
}

export function depositsForRegid(
  depositsByRegid: Map<string, DepositSlip[]>,
  regid: string | null | undefined
): DepositSlip[] {
  const key = String(regid ?? '').trim();
  if (!key) return [];
  return depositsByRegid.get(key) || [];
}
