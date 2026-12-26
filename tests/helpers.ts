import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Lokales Supabase ("supabase start"); der Schlüssel ist der öffentliche Standardschlüssel dafür
export const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
export const KEY = process.env.SUPABASE_KEY ?? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH'

export const IBANS = ['AT611904300234573201', 'DE89370400440532013000', 'AT483200000012345864']
export const newClient = () => createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } })

export type User = { sb: SupabaseClient; email: string; call: (fn: string, args?: object) => Promise<any> }
let n = 0

export async function signUp(profile = true): Promise<User> {
  const sb = newClient()
  const email = `t${Date.now()}-${n++}-${Math.random().toString(36).slice(2)}@example.com`
  const { error } = await sb.auth.signUp({ email, password: 'geheim-1234' })
  if (error) throw error
  const call = async (fn: string, args: object = {}) => {
    const r = await sb.rpc(fn, args)
    if (r.error) throw new Error(r.error.message)
    return r.data
  }
  if (profile) await call('save_profile', { p_name: `Test Person ${n}`, p_iban: IBANS[n % 3], p_paypal: null })
  return { sb, email, call }
}

/** Gruppe, in der jede Person mit eigenem Konto beigetreten ist */
export async function groupOf(mode: 'ende' | 'kasse', count: number) {
  const users: User[] = []
  for (let i = 0; i < count; i++) users.push(await signUp())
  const names = users.map((_, i) => `P${i}`)
  const g: string = await users[0].call('create_group', { p_title: 'Test', p_mode: mode, p_my_name: 'P0', p_names: names.slice(1) })
  let s = await users[0].call('group_state', { p_group: g })
  for (let i = 1; i < count; i++)
    await users[i].call('join_group', { p_token: s.invite_token, p_member: s.members[i].id, p_name: null })
  const state = () => users[0].call('group_state', { p_group: g })
  const ids: string[] = s.members.map((m: any) => m.id)
  const bal = async () => (await state()).members.map((m: any) => m.balance)
  const buy = (u: number, by: number | null, amount: number, who = ids.map((_, i) => i), id: string | null = null) =>
    users[u].call('save_expense', {
      p_group: g, p_id: id, p_title: 'Einkauf', p_descr: '', p_amount: amount,
      p_paid_by: by === null ? null : ids[by], p_who: who.map((i) => ids[i]), p_photo: null,
    })
  return { g, users, ids, state, bal, buy }
}
