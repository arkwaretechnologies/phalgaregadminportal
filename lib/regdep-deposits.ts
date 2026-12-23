import type { SupabaseClient } from '@supabase/supabase-js';
import type { DepositSlip } from '@/lib/deposit-export';

const REGID_IN_CHUNK = 120;
const PAGE_SIZE = 1000;

async function fetchDepositPage(
  client: SupabaseClient,
  queryBuilder: (query: any) => any
): Promise<{ data: any[]; error: any }> {
  const allData: any[] = [];
  let from = 0;
  let hasMore = true;

  while (hasMore) {
    let query = client
      .from('regdep')
      .select('regid, reference_no, deposit_datetime');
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

  for (let i = 0; i < uniqueRegids.length; i += REGID_IN_CHUNK) {
    const chunk = uniqueRegids.slice(i, i + REGID_IN_CHUNK);
    const { data, error } = await fetchDepositPage(client, (query) => {
      let q = query.in('regid', chunk).order('regid', { ascending: true });
      if (confcode) {
        q = q.eq('confcode', confcode);
      }
      return q;
    });

    if (error) {
      console.error('Error fetching deposit slips for report export:', error);
      continue;
    }

    for (const row of data || []) {
      const regid = String(row?.regid ?? '').trim();
      if (!regid) continue;
      const list = depositsByRegid.get(regid) || [];
      list.push({
        reference_no: row.reference_no ?? null,
        deposit_datetime: row.deposit_datetime ?? null,
      });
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
