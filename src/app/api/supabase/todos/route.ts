import { NextRequest, NextResponse } from 'next/server';

import { resolveAgendaAccessContext } from '@/lib/agenda/permissions';
import {
  getAuthenticatedSession,
  setSessionCookies,
  verifySameOrigin,
} from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { TodoItem } from '@/types/supabase';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^\d{2}:\d{2}(:\d{2})?$/;

function normalizeTodoRow(
  row: Record<string, unknown>,
  profNameMap?: Map<string, string>
): TodoItem {
  const rawTitle = row.title ?? row.task ?? row.name ?? '';
  const rawComplete = row.is_complete ?? row.completed ?? row.done ?? false;
  const rawCreatedAt = row.created_at ?? row.inserted_at ?? null;
  const profId =
    typeof row.professional_id === 'string' ? row.professional_id : null;
  const rawDueDate = typeof row.due_date === 'string' ? row.due_date : null;
  const rawDueTime =
    typeof row.due_time === 'string' ? row.due_time.slice(0, 5) : null;

  return {
    id:
      typeof row.id === 'number' || typeof row.id === 'string'
        ? row.id
        : String(row.id ?? ''),
    user_id: typeof row.user_id === 'string' ? row.user_id : null,
    organization_id:
      typeof row.organization_id === 'string' ? row.organization_id : null,
    professional_id: profId,
    professional_name:
      profId && profNameMap ? profNameMap.get(profId) ?? null : null,
    due_date: rawDueDate,
    due_time: rawDueTime,
    show_on_agenda:
      typeof row.show_on_agenda === 'boolean' ? row.show_on_agenda : true,
    title: typeof rawTitle === 'string' ? rawTitle : String(rawTitle ?? ''),
    is_complete: Boolean(rawComplete),
    created_at: typeof rawCreatedAt === 'string' ? rawCreatedAt : null,
  };
}

function isMissingTableError(error: { code?: string; message?: string }): boolean {
  const msg = (error.message ?? '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

function isMissingColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  return error?.code === '42703' || error?.code === 'PGRST204';
}

export async function GET(req: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error:
          'Variáveis SUPABASE_URL e SUPABASE_ANON_KEY não configuradas no ambiente.',
        code: 'SUPABASE_NOT_CONFIGURED',
      },
      { status: 503 }
    );
  }

  const session = await getAuthenticatedSession(req);
  if (!session) {
    return NextResponse.json(
      {
        error: 'Autenticação necessária para consultar a tabela todos.',
        code: 'UNAUTHORIZED',
      },
      { status: 401 }
    );
  }

  const supabase = createSupabaseServerClient(session.accessToken);
  let todosSchemaMigrationPending = false;
  const profNameMap = new Map<string, string>();
  let orgId: string | null = null;
  let ownProfId: string | null = null;
  let isLockedToOwn = false;

  try {
    const { context } = await resolveAgendaAccessContext(
      supabase,
      session.user.id,
      session.user.email,
      session.activeOrganizationId
    );

    if (context) {
      orgId = context.organization.id;
      const isOwner = context.organization.owner_user_id === session.user.id;
      isLockedToOwn = context.role === 'professional' && !isOwner;

      const { data: profs } = await supabase
        .from('professionals')
        .select('id, user_id, name')
        .eq('organization_id', orgId);

      for (const p of profs ?? []) {
        profNameMap.set(String(p.id), String(p.name));
        if (p.user_id === session.user.id) {
          ownProfId = String(p.id);
        }
      }
    }
  } catch {
    // Allow todos to still load even if clinic context tables are not initialized yet
  }

  let result = orgId
    ? await supabase
        .from('todos')
        .select(
          'id, user_id, organization_id, professional_id, due_date, due_time, show_on_agenda, title, is_complete, created_at'
        )
        .or(`organization_id.eq.${orgId},and(organization_id.is.null,user_id.eq.${session.user.id})`)
        .order('is_complete', { ascending: true })
        .order('due_date', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false })
    : await supabase
        .from('todos')
        .select('*')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false });

  if (result.error && isMissingColumnError(result.error)) {
    todosSchemaMigrationPending = true;
    result = await supabase
      .from('todos')
      .select('id, user_id, title, is_complete, created_at')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false });
  }

  if (
    result.error &&
    (result.error.code === '42703' ||
      (result.error.message ?? '').toLowerCase().includes('created_at'))
  ) {
    result = await supabase
      .from('todos')
      .select('*')
      .eq('user_id', session.user.id);
  }

  if (result.error) {
    if (isMissingTableError(result.error)) {
      return NextResponse.json(
        {
          error: 'A tabela "todos" ainda não existe no projeto Supabase.',
          code: 'TABLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        error: 'Não foi possível consultar os registros no Supabase.',
        code: 'SUPABASE_QUERY_ERROR',
      },
      { status: 502 }
    );
  }

  let todos = (result.data ?? []).map((row) =>
    normalizeTodoRow(row as Record<string, unknown>, profNameMap)
  );

  if (isLockedToOwn) {
    todos = todos.filter(
      (t) =>
        t.user_id === session.user.id ||
        (ownProfId !== null && t.professional_id === ownProfId)
    );
  }

  const response = NextResponse.json({
    todos,
    todosSchemaMigrationPending,
  });
  if (session.refreshed) {
    setSessionCookies(
      response,
      req,
      session.accessToken,
      session.refreshToken
    );
  }
  return response;
}

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: 'Origem da requisição não autorizada.' },
      { status: 403 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error: 'Variáveis SUPABASE_URL e SUPABASE_ANON_KEY não configuradas.',
        code: 'SUPABASE_NOT_CONFIGURED',
      },
      { status: 503 }
    );
  }

  const session = await getAuthenticatedSession(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Autenticação necessária.', code: 'UNAUTHORIZED' },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Formato de requisição inválido.' },
      { status: 400 }
    );
  }

  const record = (body ?? {}) as Record<string, unknown>;
  const rawTitle = record.title;
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';

  if (!title || title.length > 200) {
    return NextResponse.json(
      { error: 'Informe um título válido com até 200 caracteres.' },
      { status: 400 }
    );
  }

  const rawDueDate =
    typeof record.dueDate === 'string' ? record.dueDate.trim() : '';
  if (rawDueDate && !DATE_REGEX.test(rawDueDate)) {
    return NextResponse.json(
      { error: 'Data da tarefa inválida.' },
      { status: 400 }
    );
  }
  const dueDate = rawDueDate || null;

  const rawDueTime =
    typeof record.dueTime === 'string' ? record.dueTime.trim() : '';
  if (rawDueTime && !TIME_REGEX.test(rawDueTime)) {
    return NextResponse.json(
      { error: 'Horário da tarefa inválido.' },
      { status: 400 }
    );
  }
  const dueTime = rawDueTime ? rawDueTime.slice(0, 5) : null;

  const showOnAgenda =
    typeof record.showOnAgenda === 'boolean' ? record.showOnAgenda : true;
  let requestedProfId =
    typeof record.professionalId === 'string' && UUID_REGEX.test(record.professionalId)
      ? record.professionalId
      : null;

  const supabase = createSupabaseServerClient(session.accessToken);
  let orgId: string | null = null;
  const profNameMap = new Map<string, string>();

  try {
    const { context } = await resolveAgendaAccessContext(
      supabase,
      session.user.id,
      session.user.email,
      session.activeOrganizationId
    );
    if (context) {
      orgId = context.organization.id;
      const isOwner = context.organization.owner_user_id === session.user.id;
      const { data: profs } = await supabase
        .from('professionals')
        .select('id, user_id, name')
        .eq('organization_id', orgId);

      let ownProfId: string | null = null;
      for (const p of profs ?? []) {
        profNameMap.set(String(p.id), String(p.name));
        if (p.user_id === session.user.id) ownProfId = String(p.id);
      }

      if (context.role === 'professional' && !isOwner) {
        requestedProfId = ownProfId;
      } else if (requestedProfId && !profNameMap.has(requestedProfId)) {
        requestedProfId = null;
      }
    }
  } catch {
    requestedProfId = null;
  }

  let insertResult = await supabase
    .from('todos')
    .insert({
      title,
      is_complete: false,
      user_id: session.user.id,
      ...(orgId ? { organization_id: orgId } : {}),
      professional_id: requestedProfId,
      due_date: dueDate,
      due_time: dueTime,
      show_on_agenda: showOnAgenda,
    })
    .select('*')
    .single();

  if (insertResult.error && isMissingColumnError(insertResult.error)) {
    if (dueDate || dueTime || requestedProfId) {
      return NextResponse.json(
        {
          error:
            'As colunas de data, horário e vínculo com profissional ainda não existem no banco. Execute a Seção 13 do sql.md no Supabase.',
          code: 'TODOS_AGENDA_MIGRATION_PENDING',
        },
        { status: 409 }
      );
    }

    insertResult = await supabase
      .from('todos')
      .insert({
        title,
        is_complete: false,
        user_id: session.user.id,
      })
      .select('*')
      .single();
  }

  if (insertResult.error || !insertResult.data) {
    if (insertResult.error && isMissingTableError(insertResult.error)) {
      return NextResponse.json(
        {
          error: 'A tabela "todos" ainda não existe no projeto Supabase.',
          code: 'TABLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        error:
          'Não foi possível salvar a tarefa no Supabase. Verifique as colunas e políticas RLS da tabela todos (Seção 13 do sql.md).',
        code: 'SUPABASE_INSERT_ERROR',
      },
      { status: 502 }
    );
  }

  const response = NextResponse.json(
    {
      todo: normalizeTodoRow(
        insertResult.data as Record<string, unknown>,
        profNameMap
      ),
    },
    { status: 201 }
  );
  if (session.refreshed) {
    setSessionCookies(
      response,
      req,
      session.accessToken,
      session.refreshToken
    );
  }
  return response;
}

export async function PATCH(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: 'Origem da requisição não autorizada.' },
      { status: 403 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase não configurado.', code: 'SUPABASE_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const session = await getAuthenticatedSession(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Autenticação necessária.', code: 'UNAUTHORIZED' },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Formato de requisição inválido.' },
      { status: 400 }
    );
  }

  const record = (body ?? {}) as Record<string, unknown>;
  const id = record.id;
  if (typeof id !== 'string' && typeof id !== 'number') {
    return NextResponse.json(
      { error: 'Identificador da tarefa inválido.' },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = {};
  if (typeof record.is_complete === 'boolean') {
    updates.is_complete = record.is_complete;
  }
  if (typeof record.title === 'string') {
    const trimmed = record.title.trim();
    if (!trimmed || trimmed.length > 200) {
      return NextResponse.json(
        { error: 'O título deve ter entre 1 e 200 caracteres.' },
        { status: 400 }
      );
    }
    updates.title = trimmed;
  }
  if (Object.prototype.hasOwnProperty.call(record, 'dueDate')) {
    const raw =
      typeof record.dueDate === 'string' ? record.dueDate.trim() : '';
    if (raw && !DATE_REGEX.test(raw)) {
      return NextResponse.json(
        { error: 'Data da tarefa inválida.' },
        { status: 400 }
      );
    }
    updates.due_date = raw || null;
  }
  if (Object.prototype.hasOwnProperty.call(record, 'dueTime')) {
    const raw =
      typeof record.dueTime === 'string' ? record.dueTime.trim() : '';
    if (raw && !TIME_REGEX.test(raw)) {
      return NextResponse.json(
        { error: 'Horário da tarefa inválido.' },
        { status: 400 }
      );
    }
    updates.due_time = raw ? raw.slice(0, 5) : null;
  }
  if (Object.prototype.hasOwnProperty.call(record, 'professionalId')) {
    const raw = record.professionalId;
    updates.professional_id =
      typeof raw === 'string' && UUID_REGEX.test(raw) ? raw : null;
  }
  if (typeof record.showOnAgenda === 'boolean') {
    updates.show_on_agenda = record.showOnAgenda;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: 'Nenhum campo válido informado para atualização.' },
      { status: 400 }
    );
  }

  const supabase = createSupabaseServerClient(session.accessToken);
  const profNameMap = new Map<string, string>();
  try {
    const { context } = await resolveAgendaAccessContext(
      supabase,
      session.user.id,
      session.user.email,
      session.activeOrganizationId
    );
    if (context) {
      const { data: profs } = await supabase
        .from('professionals')
        .select('id, name')
        .eq('organization_id', context.organization.id);
      for (const p of profs ?? []) {
        profNameMap.set(String(p.id), String(p.name));
      }
    }
  } catch {
    // Optional enrichment
  }

  const { data, error } = await supabase
    .from('todos')
    .update(updates)
    .eq('id', id)
    .select('*')
    .single();

  if (error && isMissingColumnError(error)) {
    return NextResponse.json(
      {
        error:
          'Execute a Seção 13 do sql.md para editar data, horário ou profissional vinculado nas tarefas.',
        code: 'TODOS_AGENDA_MIGRATION_PENDING',
      },
      { status: 409 }
    );
  }

  if (error || !data) {
    return NextResponse.json(
      { error: 'Não foi possível atualizar a tarefa.' },
      { status: 404 }
    );
  }

  const response = NextResponse.json({
    todo: normalizeTodoRow(data as Record<string, unknown>, profNameMap),
  });
  if (session.refreshed) {
    setSessionCookies(
      response,
      req,
      session.accessToken,
      session.refreshToken
    );
  }
  return response;
}

export async function DELETE(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: 'Origem da requisição não autorizada.' },
      { status: 403 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase não configurado.', code: 'SUPABASE_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const session = await getAuthenticatedSession(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Autenticação necessária.', code: 'UNAUTHORIZED' },
      { status: 401 }
    );
  }

  const idParam = req.nextUrl.searchParams.get('id');
  if (!idParam || idParam.length > 64) {
    return NextResponse.json(
      { error: 'Informe o ID da tarefa para exclusão.' },
      { status: 400 }
    );
  }

  const parsedId = /^\d+$/.test(idParam) ? Number(idParam) : idParam;

  const supabase = createSupabaseServerClient(session.accessToken);
  const { error } = await supabase
    .from('todos')
    .delete()
    .eq('id', parsedId);

  if (error) {
    return NextResponse.json(
      { error: 'Não foi possível excluir a tarefa.' },
      { status: 502 }
    );
  }

  const response = NextResponse.json({ ok: true });
  if (session.refreshed) {
    setSessionCookies(
      response,
      req,
      session.accessToken,
      session.refreshToken
    );
  }
  return response;
}
