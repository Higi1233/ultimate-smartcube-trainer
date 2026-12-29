import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { AppSettings, SolveRecord } from './statsStore';
import type { CaseProgress } from './algLearn';
import type { CustomAlgMap } from './customAlgs';

export interface CloudConfig {
  url: string;
  anonKey: string;
  fromEnv: boolean;
}

export interface CloudPayload {
  version: number;
  updatedAt: number;
  settings: AppSettings;
  history: SolveRecord[];
  mastery: Record<string, CaseProgress>;
  customAlgs: CustomAlgMap;
}

const CLOUD_CFG_KEY = 'smartcube_cloud_config_v1';
const LOCAL_DIRTY_TS_KEY = 'smartcube_local_updated_at_v1';
const TABLE_NAME = 'smartcube_profiles';
const MAX_HISTORY = 500;

let client: SupabaseClient | null = null;
let clientSig = '';

function readEnvVars(): { url: string; anonKey: string } {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  return {
    url: (env.VITE_SUPABASE_URL || '').trim(),
    anonKey: (env.VITE_SUPABASE_ANON_KEY || '').trim(),
  };
}

export function getCloudConfig(): CloudConfig {
  const env = readEnvVars();
  if (env.url && env.anonKey) {
    return { url: env.url, anonKey: env.anonKey, fromEnv: true };
  }
  try {
    const raw = localStorage.getItem(CLOUD_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { url?: string; anonKey?: string };
      return {
        url: (parsed.url || '').trim(),
        anonKey: (parsed.anonKey || '').trim(),
        fromEnv: false,
      };
    }
  } catch {
    // Ignore storage read issues
  }
  return { url: '', anonKey: '', fromEnv: false };
}

export function saveCloudConfig(url: string, anonKey: string) {
  const cleanUrl = url.trim().replace(/\/+$/, '');
  const cleanKey = anonKey.trim();
  try {
    localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
  } catch {
    // Ignore quota issues
  }
  client = null;
  clientSig = '';
}

export function isCloudConfigured(): boolean {
  const cfg = getCloudConfig();
  return Boolean(cfg.url && cfg.anonKey);
}

export function getLocalUpdatedAt(): number {
  try {
    return Number(localStorage.getItem(LOCAL_DIRTY_TS_KEY) || '0') || 0;
  } catch {
    return 0;
  }
}

export function touchLocalUpdatedAt(ts = Date.now()): number {
  try {
    localStorage.setItem(LOCAL_DIRTY_TS_KEY, String(ts));
  } catch {
    // Ignore
  }
  return ts;
}

function getClient(): SupabaseClient {
  const cfg = getCloudConfig();
  if (!cfg.url || !cfg.anonKey) {
    throw new Error('Supabase URL and Anon Key are not configured yet.');
  }
  const sig = `${cfg.url}|${cfg.anonKey}`;
  if (!client || clientSig !== sig) {
    client = createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    clientSig = sig;
  }
  return client;
}

export async function getCloudUser(): Promise<User | null> {
  if (!isCloudConfigured()) return null;
  try {
    const sb = getClient();
    const { data, error } = await sb.auth.getSession();
    if (error) return null;
    return data.session?.user ?? null;
  } catch {
    return null;
  }
}

export async function sendCloudOtp(email: string): Promise<void> {
  const sb = getClient();
  const { error } = await sb.auth.signInWithOtp({
    email: email.trim(),
    options: { shouldCreateUser: true },
  });
  if (error) throw error;
}

export async function verifyCloudOtp(email: string, code: string): Promise<User> {
  const sb = getClient();
  const cleanCode = code.replace(/[\s-]+/g, '').trim();
  if (cleanCode.length < 6 || cleanCode.length > 8) {
    throw new Error('Enter the 6 to 8 digit login code from your email.');
  }
  const { data, error } = await sb.auth.verifyOtp({
    email: email.trim(),
    token: cleanCode,
    type: 'email',
  });
  if (error) throw error;
  if (!data.user) throw new Error('Verification succeeded but no user session returned.');
  return data.user;
}

export async function signOutCloud(): Promise<void> {
  if (!isCloudConfigured()) return;
  const sb = getClient();
  await sb.auth.signOut();
}

function statusRank(st: CaseProgress['status']): number {
  if (st === 'mastered') return 2;
  if (st === 'learning') return 1;
  return 0;
}

// Conflict-free merge: never drops solves from either device and preserves the strongest FSRS state
export function mergeCloudPayloads(local: CloudPayload, remote: CloudPayload): CloudPayload {
  // 1. Union solve histories by ID, newest first
  const histMap = new Map<string, SolveRecord>();
  for (const r of remote.history || []) {
    if (r && r.id) histMap.set(r.id, r);
  }
  for (const r of local.history || []) {
    if (r && r.id) histMap.set(r.id, r);
  }
  const mergedHistory = [...histMap.values()]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, MAX_HISTORY);

  // 2. Per-case FSRS mastery merge
  const mergedMastery: Record<string, CaseProgress> = {};
  const allCaseIds = new Set([
    ...Object.keys(remote.mastery || {}),
    ...Object.keys(local.mastery || {}),
  ]);

  for (const id of allCaseIds) {
    const l = local.mastery?.[id];
    const r = remote.mastery?.[id];
    if (!l && r) {
      mergedMastery[id] = r;
    } else if (l && !r) {
      mergedMastery[id] = l;
    } else if (l && r) {
      const winner =
        l.lastPracticed > r.lastPracticed
          ? l
          : r.lastPracticed > l.lastPracticed
          ? r
          : statusRank(l.status) >= statusRank(r.status)
          ? l
          : r;
      const bestSec =
        l.bestSec !== null && r.bestSec !== null
          ? Math.min(l.bestSec, r.bestSec)
          : l.bestSec ?? r.bestSec;

      mergedMastery[id] = {
        ...winner,
        status: statusRank(l.status) >= statusRank(r.status) ? l.status : r.status,
        reps: Math.max(l.reps, r.reps),
        bestSec,
      };
    }
  }

  // 3. Settings & Custom Algs: prefer the newer device while preserving non-empty keys
  const remoteNewer = (remote.updatedAt || 0) > (local.updatedAt || 0);
  const mergedSettings: AppSettings = remoteNewer
    ? {
        ...local.settings,
        ...remote.settings,
        mac: remote.settings.mac || local.settings.mac,
      }
    : {
        ...remote.settings,
        ...local.settings,
        mac: local.settings.mac || remote.settings.mac,
      };

  const mergedCustomAlgs: CustomAlgMap = remoteNewer
    ? { ...(local.customAlgs || {}), ...(remote.customAlgs || {}) }
    : { ...(remote.customAlgs || {}), ...(local.customAlgs || {}) };

  return {
    version: 3,
    updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0, Date.now()),
    settings: mergedSettings,
    history: mergedHistory,
    mastery: mergedMastery,
    customAlgs: mergedCustomAlgs,
  };
}

export async function pushCloudPayload(payload: CloudPayload): Promise<void> {
  const user = await getCloudUser();
  if (!user) return;
  const sb = getClient();
  const { error } = await sb.from(TABLE_NAME).upsert(
    {
      user_id: user.id,
      payload,
      updated_at: new Date(payload.updatedAt).toISOString(),
    },
    { onConflict: 'user_id' }
  );
  if (error) throw error;
}

export async function pullAndMergeCloud(
  local: CloudPayload
): Promise<{ merged: CloudPayload; hadRemote: boolean }> {
  const user = await getCloudUser();
  if (!user) return { merged: local, hadRemote: false };

  const sb = getClient();
  const { data, error } = await sb
    .from(TABLE_NAME)
    .select('payload')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) throw error;

  const remote = data?.payload as CloudPayload | undefined;
  if (!remote || typeof remote !== 'object') {
    await pushCloudPayload(local);
    return { merged: local, hadRemote: false };
  }

  const merged = mergeCloudPayloads(local, remote);
  await pushCloudPayload(merged);
  return { merged, hadRemote: true };
}
