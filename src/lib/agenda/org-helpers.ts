import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

import { createSupabaseAdminClient } from '@/lib/supabase/server';
import type { AgendaOrganization } from '@/types/agenda';

export function buildOrganizationSlug(clinicName: string, userId: string): string {
  const base = clinicName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);

  const prefix = base || 'clinica';
  const userPart =
    userId.replace(/[^a-z0-9]/gi, '').slice(0, 6).toLowerCase() || 'usr';
  const randPart = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 5)}`;
  return `${prefix}-${userPart}-${randPart}`;
}

async function insertOrgMinimal(
  client: SupabaseClient,
  orgId: string,
  params: {
    ownerUserId: string;
    name: string;
    timezone: string;
  }
): Promise<{ error: { code?: string; message?: string } | null }> {
  const slug = buildOrganizationSlug(params.name, params.ownerUserId);

  let { error } = await client.from('organizations').insert({
    id: orgId,
    owner_user_id: params.ownerUserId,
    name: params.name,
    slug,
    timezone: params.timezone,
  });

  if (
    error &&
    (error.code === '42703' ||
      (error.message ?? '').toLowerCase().includes('slug'))
  ) {
    const fallback = await client.from('organizations').insert({
      id: orgId,
      owner_user_id: params.ownerUserId,
      name: params.name,
      timezone: params.timezone,
    });
    error = fallback.error;
  } else if (error && error.code === '23505') {
    const retrySlug = buildOrganizationSlug(
      params.name,
      `${params.ownerUserId}${Math.random().toString(36).slice(2, 6)}`
    );
    const retry = await client.from('organizations').insert({
      id: orgId,
      owner_user_id: params.ownerUserId,
      name: params.name,
      slug: retrySlug,
      timezone: params.timezone,
    });
    error = retry.error;
  }

  return { error };
}

async function ensureAdminMembership(
  client: SupabaseClient,
  orgId: string,
  params: {
    ownerUserId: string;
    displayName?: string | null;
    email?: string | null;
  }
) {
  const baseMember = {
    organization_id: orgId,
    user_id: params.ownerUserId,
    role: 'admin',
    display_name: params.displayName || 'Administrador',
    email: params.email || null,
  };

  const { error: memberErr } = await client
    .from('organization_members')
    .upsert(
      {
        ...baseMember,
        is_active: true,
        invite_status: 'active',
      },
      { onConflict: 'organization_id,user_id' }
    );

  if (memberErr && memberErr.code === '42703') {
    await client
      .from('organization_members')
      .upsert(baseMember, { onConflict: 'organization_id,user_id' });
  }
}

export async function insertOrganizationWithFallback(
  supabase: SupabaseClient,
  params: {
    ownerUserId: string;
    name: string;
    timezone?: string;
    displayName?: string | null;
    email?: string | null;
  }
): Promise<{
  organization: AgendaOrganization | null;
  error: { code?: string; message?: string } | null;
}> {
  const timezone = params.timezone || 'America/Sao_Paulo';
  const orgId = randomUUID();

  // 1) Insert WITHOUT .select() (Prefer: return=minimal) so PostgreSQL does not
  // evaluate SELECT RLS (is_org_member STABLE snapshot) on INSERT ... RETURNING.
  let { error: orgError } = await insertOrgMinimal(supabase, orgId, {
    ownerUserId: params.ownerUserId,
    name: params.name,
    timezone,
  });

  if (!orgError) {
    await ensureAdminMembership(supabase, orgId, params);
    return {
      organization: {
        id: orgId,
        owner_user_id: params.ownerUserId,
        name: params.name,
        timezone,
      },
      error: null,
    };
  }

  // 2) Fallback: RPC SECURITY DEFINER (if applied in Supabase)
  if (orgError.code === '42501') {
    const { data: rpcOrgId, error: rpcErr } = await supabase.rpc(
      'create_clinic_organization',
      {
        clinic_name: params.name,
        clinic_timezone: timezone,
        display_name: params.displayName || 'Administrador',
        member_email: params.email || null,
      }
    );

    if (!rpcErr && typeof rpcOrgId === 'string' && rpcOrgId) {
      return {
        organization: {
          id: rpcOrgId,
          owner_user_id: params.ownerUserId,
          name: params.name,
          timezone,
        },
        error: null,
      };
    }

    // 3) Fallback: server-side service role client (when SUPABASE_SERVICE_ROLE_KEY is configured)
    const adminClient = createSupabaseAdminClient();
    if (adminClient) {
      const adminRes = await insertOrgMinimal(adminClient, orgId, {
        ownerUserId: params.ownerUserId,
        name: params.name,
        timezone,
      });
      if (!adminRes.error) {
        await ensureAdminMembership(adminClient, orgId, params);
        return {
          organization: {
            id: orgId,
            owner_user_id: params.ownerUserId,
            name: params.name,
            timezone,
          },
          error: null,
        };
      }
      orgError = adminRes.error;
    }
  }

  return {
    organization: null,
    error: orgError ?? { code: 'ERR', message: 'Falha ao inserir clínica' },
  };
}
