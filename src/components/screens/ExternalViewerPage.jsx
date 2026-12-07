import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient.js'
import { createExternalViewerClient } from '@/lib/externalViewerClient.js'
import { DashNavbar } from '@/components/ui/dashboard_components/DashNavbar.jsx'
import { TopDashRow } from '@/components/ui/dashboard_components/TopDashRow.jsx'
import { StrategyRow } from '@/components/ui/dashboard_components/StrategyRow.jsx'
import { MaturityLevelGuard } from '@/components/ui/Lightboxes/MaturityLevelGuard.jsx'
import { LoadingDots } from '@/components/ui/LoadingDots.jsx'
import './MspDashboard.css'
import './ExternalViewerPage.css'

const strategyNames = [
  'Patch Applications',
  'Patch Operating Systems',
  'Regular Backups',
  'Application Control',
  'Multi-Factor Authentication',
  'Restrict Administrative Privileges',
  'Restrict Microsoft Office Macros',
  'User Application Hardening',
]

function formatTimeRemaining(totalMinutes) {
  const unit = totalMinutes >= 1440 ? 'day' : totalMinutes >= 60 ? 'hour' : 'minute'
  const value = unit === 'day' ? Math.floor(totalMinutes / 1440)
    : unit === 'hour' ? Math.floor(totalMinutes / 60)
      : totalMinutes
  return `${value} ${unit}${value === 1 ? '' : 's'}`
}

export default function ExternalViewerPage({ user, onSignOut, linkId, isPreview = false }) {
  const [tenant, setTenant] = useState(null)
  const [recipientEmail, setRecipientEmail] = useState('')
  const [viewerClient] = useState(() => createExternalViewerClient(linkId))
  const [loading, setLoading] = useState(Boolean(linkId))
  const [loadError, setLoadError] = useState('')
  const [remainingMinutes, setRemainingMinutes] = useState(null)
  const [activeMaturityLevel, setActiveMaturityLevel] = useState(1)
  const [strategyScores, setStrategyScores] = useState({})
  const [blockedMaturityLevel, setBlockedMaturityLevel] = useState(null)
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')

  useEffect(() => {
    if (!linkId) return undefined

    let isCancelled = false
    let wasRevoked = false
    let revocationChannel = null
    let countdownInterval = null
    let updateCountdown = null
    let remainingAtActivation = 0
    let activatedAt = 0
    let renewalVersion = 0

    function setCountdown(expiresAt, serverTime) {
      const remaining = Date.parse(expiresAt) - Date.parse(serverTime)
      if (!Number.isFinite(remaining)) return false
      remainingAtActivation = remaining
      activatedAt = Date.now()
      updateCountdown?.()
      return true
    }

    function closeRevokedView(message = 'This external viewer link has been revoked.') {
      if (isCancelled || wasRevoked) return
      wasRevoked = true
      setTenant(null)
      setBlockedMaturityLevel(null)
      setLoadError(message)
      setLoading(false)
      window.clearInterval(countdownInterval)
      void viewerClient.auth.signOut({ scope: 'local' })
    }

    async function activateViewer() {
      setLoading(true)
      setLoadError('')

      try {
        let { data: { user: viewerUser } } = await viewerClient.auth.getUser()
        if (isCancelled) return
        if (!viewerUser?.is_anonymous) {
          await viewerClient.auth.signOut({ scope: 'local' })
          if (isCancelled) return
          const { data, error } = await viewerClient.auth.signInAnonymously()
          if (error) throw error
          viewerUser = data.user
        }
        if (isCancelled) return

        const { data: activation, error: activationError } = await supabase.functions.invoke(
          'create-external-viewer-session',
          { body: { link_id: linkId, viewer_user_id: viewerUser?.id, is_preview: isPreview } },
        )

        if (activationError) {
          const details = await activationError.context?.json?.().catch(() => null)
          if (isCancelled) return
          if (details?.code === 'link_expired' || details?.code === 'link_revoked') {
            setLoadError(details.code === 'link_expired'
              ? 'This external viewer link has expired.'
              : 'This external viewer link has been revoked.')
            return
          }
          throw activationError
        }
        if (!activation?.tenant_id) throw new Error('Viewer link is unavailable.')
        if (isCancelled) return

        updateCountdown = () => {
          const remaining = Math.max(0, remainingAtActivation - (Date.now() - activatedAt))
          setRemainingMinutes(remaining > 0 ? Math.max(1, Math.floor(remaining / 60_000)) : 0)
        }
        if (!setCountdown(activation.expires_at, activation.server_time)) throw new Error('Viewer expiry is unavailable.')
        countdownInterval = window.setInterval(updateCountdown, 1000)
        document.addEventListener('visibilitychange', updateCountdown)

        await viewerClient.realtime.setAuth()
        if (isCancelled) return

        async function refreshViewerExpiry() {
          const startingVersion = renewalVersion
          const { data, error } = await supabase.functions.invoke('create-external-viewer-session', {
            body: { link_id: linkId, viewer_user_id: viewerUser.id, is_preview: isPreview },
          })
          if (isCancelled || wasRevoked || startingVersion !== renewalVersion) return
          if (error) {
            const details = await error.context?.json?.().catch(() => null)
            if (isCancelled || wasRevoked || startingVersion !== renewalVersion) return
            if (details?.code === 'link_revoked' || details?.code === 'link_expired') {
              closeRevokedView(details.code === 'link_expired'
                ? 'This external viewer link has expired.'
                : 'This external viewer link has been revoked.')
            }
            return
          }
          if (data?.tenant_id === activation.tenant_id) setCountdown(data.expires_at, data.server_time)
        }

        revocationChannel = viewerClient
          .channel(`external-viewer:${viewerUser.id}`, { config: { private: true } })
          .on('broadcast', { event: 'viewer_link_revoked' }, (payload) => {
            const revokedLinkId = payload?.link_id || payload?.payload?.link_id
            if (revokedLinkId === linkId) closeRevokedView()
          })
          .on('broadcast', { event: 'viewer_link_renewed' }, (payload) => {
            const renewal = payload?.payload || payload
            if (!isCancelled && !wasRevoked && renewal?.link_id === linkId) {
              renewalVersion += 1
              setCountdown(renewal.expires_at, renewal.server_time)
            }
          })

        const channelStatus = await new Promise((resolve) => {
          revocationChannel.subscribe((status) => {
            if (status === 'SUBSCRIBED') void refreshViewerExpiry().catch(() => {})
            if (['SUBSCRIBED', 'CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
              resolve(status)
            }
          })
        })

        if (channelStatus !== 'SUBSCRIBED') {
          throw new Error('Unable to establish the viewer revocation connection.')
        }
        if (wasRevoked || isCancelled) return

        const { data, error } = await viewerClient
          .from('tenants')
          .select('id, name, display_name, msp_id')
          .eq('id', activation.tenant_id)
          .maybeSingle()

        if (error || !data) throw error || new Error('Tenant is unavailable.')
  if (isCancelled || wasRevoked) return

          setRecipientEmail(activation.recipient_email || '')
        setTenant({
          ...data,
          display_name: data.display_name?.trim() || data.name,
        })
      } catch {
        if (!isCancelled) {
          setTenant(null)
          setLoadError(isPreview
            ? 'This tenant cannot be previewed right now. Please try again.'
            : 'This external viewer link is unavailable. Please try again or contact the sender.')
        }
      } finally {
        if (!isCancelled) setLoading(false)
      }
    }

    activateViewer()
    return () => {
      isCancelled = true
      window.clearInterval(countdownInterval)
      if (updateCountdown) document.removeEventListener('visibilitychange', updateCountdown)
      if (revocationChannel) void viewerClient.removeChannel(revocationChannel)
    }
  }, [isPreview, linkId, user?.id, viewerClient])

  const handleScoreChange = useCallback((strategyName, score, maturityLevel) => {
    setStrategyScores((currentScores) => ({
      ...currentScores,
      [maturityLevel]: {
        ...currentScores[maturityLevel],
        [strategyName]: score,
      },
    }))
  }, [])

  function handleMaturityLevelSelect(requestedLevel) {
    if (requestedLevel === 1) {
      setActiveMaturityLevel(1)
      return
    }

    const prerequisiteScores = strategyScores[requestedLevel - 1] || {}
    const isReady = strategyNames.every((strategyName) => prerequisiteScores[strategyName] === 100)
    if (isReady) setActiveMaturityLevel(requestedLevel)
    else setBlockedMaturityLevel(requestedLevel)
  }

  async function handleSignOut() {
    if (!onSignOut || signingOut) return
    setSigningOut(true)
    setSignOutError('')
    try {
      const { error } = await viewerClient?.auth.signOut({ scope: 'local' }) || {}
      if (error) throw error
      await onSignOut()
    } catch {
      setSignOutError('Sign out failed. Please try again.')
    } finally {
      setSigningOut(false)
    }
  }

  const pageError = loadError || (!linkId
    ? isPreview ? 'Select a tenant to preview.' : 'This viewer link is unavailable.'
    : '')

  return (
    <div className="msp-dashboard viewed-link-page">
      {!loading && !pageError && tenant && remainingMinutes !== null && (
        <div className="link-timer-cont">
          <p className={`viewed-link-countdown ${remainingMinutes >= 1440 ? 'is-days' : remainingMinutes >= 60 ? 'is-hours' : 'is-minutes'}`}>
            {remainingMinutes > 0
              ? <>This link expires in: <strong>{formatTimeRemaining(remainingMinutes)}</strong></>
              : 'This link has expired.'}
          </p>
        </div>
      )}

      <DashNavbar
        activeLevel={activeMaturityLevel}
        onLevelSelect={handleMaturityLevelSelect}
        mspName="Shared dashboard"
        onSignOut={handleSignOut}
        signingOut={signingOut}
        signOutError={signOutError}
        userProfile={{
          name: (isPreview && recipientEmail) || user?.email || 'External viewer',
          email: (isPreview && recipientEmail) || user?.email,
          role: 'external_viewer',
        }}
      />

      <main className="viewed-link-main">
        {loading ? (
          <p className="viewed-link-message" role="status">Loading shared dashboard<LoadingDots /></p>
        ) : pageError ? (
          <p className="viewed-link-message is-error" role="alert">{pageError}</p>
        ) : tenant && (
          <>
            <TopDashRow
              tenantName={tenant.display_name}
              scores={Object.values(strategyScores[activeMaturityLevel] || {}).filter(Number.isFinite)}
              expectedScoreCount={strategyNames.length}
            />

            <section className="msp-dashboard-strategies" aria-labelledby="viewed-link-strategies-title">
              <div className="msp-dashboard-strategies-heading">
                <div>
                  <h2 className="msp-dashboard-strategies-title" id="viewed-link-strategies-title">Strategies</h2>
                </div>
                <span className="msp-dashboard-strategies-count">8 strategies</span>
              </div>
              <div className="msp-dashboard-strategies-list">
                {strategyNames.map((strategyName) => (
                  <StrategyRow
                    key={strategyName}
                    strategyName={strategyName}
                    maturityLevel={activeMaturityLevel}
                    tenantId={tenant.id}
                    mspId={tenant.msp_id}
                    userId={user?.id}
                    reviewerRole="external_viewer"
                    readOnly
                    supabaseClient={viewerClient}
                    onScoreChange={handleScoreChange}
                  />
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="viewed-link-footer">
        <span>Pathwise Systems</span>
        <span>Essential Eight compliance monitoring</span>
      </footer>

      {blockedMaturityLevel && (
        <MaturityLevelGuard
          requiredLevel={blockedMaturityLevel}
          onClose={() => setBlockedMaturityLevel(null)}
        />
      )}
    </div>
  )
}