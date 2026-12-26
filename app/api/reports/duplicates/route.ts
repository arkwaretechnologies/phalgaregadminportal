import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { requireAuth } from '@/lib/auth';
import { APPROVED_STATUS_VALUES } from '@/lib/registration-status';
import { groupRegdByDuplicateKey } from '@/lib/participant-duplicates';
import { depositsForRegid, fetchDepositsByRegids } from '@/lib/regdep-deposits';
import {
  buildReportCacheKey,
  storeAndRespondReport,
  tryCachedReportResponse,
} from '@/lib/redis';

// Force dynamic rendering
export const dynamic = 'force-dynamic';

// Helper function to fetch all records without Supabase's default 1000 row limit
async function fetchAllRecords(
  table: string,
  queryBuilder: (query: any) => any,
  pageSize: number = 1000
): Promise<{ data: any[]; error: any }> {
  const allData: any[] = [];
  let from = 0;
  let hasMore = true;

  while (hasMore) {
    let query = supabase.from(table).select('*');
    query = queryBuilder(query);
    query = query.range(from, from + pageSize - 1);

    const { data, error } = await query;

    if (error) {
      return { data: [], error };
    }

    if (data && data.length > 0) {
      allData.push(...data);
      from += pageSize;
      hasMore = data.length === pageSize;
    } else {
      hasMore = false;
    }
  }

  return { data: allData, error: null };
}

export async function GET(request: NextRequest) {
  try {
    await requireAuth(['admin', 'reviewer']);

    const searchParams = request.nextUrl.searchParams;
    const confcode = searchParams.get('confcode');
    const statusFilter = searchParams.get('status') || 'ALL'; // PENDING | APPROVED | ALL

    if (!confcode || confcode.trim() === '') {
      return NextResponse.json(
        { error: 'confcode query parameter is required' },
        { status: 400 }
      );
    }

    const cacheKey = buildReportCacheKey('duplicates-deposit-split', searchParams);
    const cachedResponse = await tryCachedReportResponse(cacheKey);
    if (cachedResponse) return cachedResponse;

    // Fetch regh for this conference (optionally filter by status)
    const { data: registrations, error: regError } = await fetchAllRecords(
      'regh',
      (query) => {
        query = query.eq('confcode', confcode.trim()).order('regdate', { ascending: false });
        if (statusFilter === 'PENDING') {
          query = query.eq('status', 'PENDING');
        } else if (statusFilter === 'APPROVED') {
          query = query.in('status', [...APPROVED_STATUS_VALUES]);
        } else {
          // ALL: PENDING + APPROVED (and null pending-like); never include REJECTED
          query = query.or('status.is.null,status.neq.REJECTED');
        }
        return query;
      }
    );

    if (regError) {
      console.error('Error fetching registrations:', regError);
      return NextResponse.json(
        { error: 'Failed to fetch registrations' },
        { status: 500 }
      );
    }

    const regids = (registrations || []).map((r: any) => r?.regid).filter((id: any) => id);
    if (regids.length === 0) {
      return storeAndRespondReport(cacheKey, { groups: [] });
    }

    const depositsByRegid = await fetchDepositsByRegids(supabase, regids, confcode.trim());

    // Fetch all regd rows for these registrations (chunk .in() to avoid URL length limits)
    const CHUNK_SIZE = 200;
    const allParticipants: any[] = [];

    for (let i = 0; i < regids.length; i += CHUNK_SIZE) {
      const chunk = regids.slice(i, i + CHUNK_SIZE);
      const { data: regdRows, error: regdError } = await fetchAllRecords(
        'regd',
        (query) =>
          query
            .in('regid', chunk)
            .eq('confcode', confcode.trim())
            .order('regid', { ascending: true })
            .order('linenum', { ascending: true })
      );

      if (regdError) {
        console.error('Error fetching participants:', regdError);
        return NextResponse.json(
          { error: 'Failed to fetch participants' },
          { status: 500 }
        );
      }

      allParticipants.push(...(regdRows || []));
    }

    // Attach registration summary to each participant
    const participantsWithReg = allParticipants.map((p: any) => {
      const reg = (registrations || []).find((r: any) => r.regid === p.regid);
      return {
        ...p,
        registration: reg
          ? {
              regid: reg.regid,
              batchnum: reg.batchnum,
              confcode: reg.confcode,
              regdate: reg.regdate,
              status: reg.status,
              deposits: depositsForRegid(depositsByRegid, reg.regid),
            }
          : null,
      };
    });

    // Group by (confcode, lastname, firstname, province, lgu) so we only show duplicates with same LGU and Province
    const keyToParticipants = groupRegdByDuplicateKey(participantsWithReg);

    // Keep only groups with count > 1 and build response with original fields
    const groups: Array<{
      confcode: string | null;
      lastname: string | null;
      firstname: string | null;
      suffix: string | null;
      province: string | null;
      lgu: string | null;
      count: number;
      earliest_regdate: string | null;
      participants: any[];
    }> = [];

    for (const key of Object.keys(keyToParticipants)) {
      const list = keyToParticipants[key];
      if (list.length <= 1) continue;
      const first = list[0];
      const regdates = list
        .map((p: any) => p.registration?.regdate)
        .filter((d: any) => d != null)
        .map((d: string) => new Date(d).getTime());
      const earliestRegdate = regdates.length > 0
        ? new Date(Math.min(...regdates)).toISOString()
        : null;

      groups.push({
        confcode: first.confcode ?? null,
        lastname: first.lastname ?? null,
        firstname: first.firstname ?? null,
        suffix: first.suffix ?? null,
        province: first.province ?? null,
        lgu: first.lgu ?? null,
        count: list.length,
        earliest_regdate: earliestRegdate,
        participants: list,
      });
    }

    // Sort by lastname, firstname, then province, lgu
    groups.sort((a, b) => {
      const aLast = (a.lastname ?? '').toLowerCase();
      const bLast = (b.lastname ?? '').toLowerCase();
      if (aLast !== bLast) return aLast.localeCompare(bLast);
      const aFirst = (a.firstname ?? '').toLowerCase();
      const bFirst = (b.firstname ?? '').toLowerCase();
      if (aFirst !== bFirst) return aFirst.localeCompare(bFirst);
      const aProv = (a.province ?? '').toLowerCase();
      const bProv = (b.province ?? '').toLowerCase();
      if (aProv !== bProv) return aProv.localeCompare(bProv);
      return (a.lgu ?? '').toLowerCase().localeCompare((b.lgu ?? '').toLowerCase());
    });

    return storeAndRespondReport(cacheKey, { groups });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (error.message === 'Forbidden') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    console.error('Error fetching duplicates report:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
