import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const viewerClients = new Map()

export function createExternalViewerClient(linkId) {
  if (viewerClients.has(linkId)) return viewerClients.get(linkId)

  const client = createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: false,
      persistSession: true,
      storage: window.sessionStorage,
      storageKey: `pathwise_external_viewer_${linkId}`,
    },
  })
  viewerClients.set(linkId, client)
  return client
}