// Beide Werte sind öffentlich und stehen in jeder ausgelieferten App.
// Geschützt sind die Daten durch die Prüfungen in supabase/migrations.
export const SUPABASE_URL: string = import.meta.env?.VITE_SUPABASE_URL ?? 'https://kbwsoinbxnuxepuiobdw.supabase.co'
export const SUPABASE_KEY: string = import.meta.env?.VITE_SUPABASE_KEY ?? 'sb_publishable_WszQfzQIFzKk7pZxRBv3og_g8cckUlj'
