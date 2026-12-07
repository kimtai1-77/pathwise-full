
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient.js';
import { StrategyRow } from '@/components/ui/dashboard_components/StrategyRow.jsx';
import { LoadingDots } from '@/components/ui/LoadingDots.jsx';
import { TenantAddingForm } from '@/components/ui/drawers/TenantAddingForm.jsx';
import { DashNavbar } from '@/components/ui/dashboard_components/DashNavbar.jsx';
import { OrgSettings } from '@/components/ui/dashboard_components/OrgSettings.jsx';
import { OnboardingLightbox } from '@/components/ui/Lightboxes/OnboardingLightbox.jsx';
import { OwnerProfileSettingsDialog } from '@/components/ui/dashboard_components/OwnerProfileSettingsDialog.jsx';
import { MaturityLevelGuard } from '@/components/ui/Lightboxes/MaturityLevelGuard.jsx';
import { MagicLinkSender } from '@/components/ui/Lightboxes/MagicLinkSender.jsx';
import { MagicLinkViewer } from '@/components/ui/Lightboxes/MagicLinkViewer.jsx';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock.js';
import { TopDashRow } from '@/components/ui/dashboard_components/TopDashRow.jsx';
import { fetchTenantNotifications } from '@/utils/tenantNotifications.js';
import './MspDashboard.css';

const strategyNames = [
  'Patch Applications',
  'Patch Operating Systems',
  'Regular Backups',
  'Application Control',
  'Multi-Factor Authentication',
  'Restrict Administrative Privileges',
  'Restrict Microsoft Office Macros',
  'User Application Hardening',
];
export default function MspDashboard({ user, profile, onSignOut, viewerTenantId = '', previewTenantId = '' }) {
  const [tenants, setTenants] = useState([]);
  const [tenantNotificationsState, setTenantNotificationsState] = useState({ scopeKey: '', byTenant: {} });
  const [notificationRefreshKey, setNotificationRefreshKey] = useState(0);
  const [liveControlVersions, setLiveControlVersions] = useState({});
  const [liveReconnectVersion, setLiveReconnectVersion] = useState(0);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [strategyScores, setStrategyScores] = useState({});
  const [activeMaturityLevel, setActiveMaturityLevel] = useState(1);
  const [blockedMaturityLevel, setBlockedMaturityLevel] = useState(null);
  const [tenantsCollapsed, setTenantsCollapsed] = useState(true);
  const [tenantSearch, setTenantSearch] = useState('');
  const [tenantFormOpen, setTenantFormOpen] = useState(false);
  const [tenantError, setTenantError] = useState('');
  const [profileSettingsOpen, setProfileSettingsOpen] = useState(false);
  const [orgSettingsOpen, setOrgSettingsOpen] = useState(false);
  const [mspLogoUrl, setMspLogoUrl] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [magicLink, setMagicLink] = useState(null);
  const [magicLinkSenderOpen, setMagicLinkSenderOpen] = useState(false);
  const [magicLinkTenantId, setMagicLinkTenantId] = useState('');
  const [magicLinkViewerOpen, setMagicLinkViewerOpen] = useState(false);
  const [linkClock, setLinkClock] = useState(() => Date.now());
  const [profileName, setProfileName] = useState(profile?.full_name || '');
  const isExternalViewer = Boolean(viewerTenantId);
  const isReadOnlyPreview = Boolean(previewTenantId);
  const isReadOnlyViewer = isExternalViewer || isReadOnlyPreview;
  const tenantViewId = viewerTenantId || previewTenantId;
  const profileRole = isReadOnlyViewer ? 'external_viewer' : profile?.role || '';
  const profileMspId = profile?.msp_id || '';
  const canManageLinks = !isReadOnlyViewer && ['owner', 'msp_admin', 'technician'].includes(profileRole);
  const [mspDisplayName, setMspDisplayName] = useState('');
  const [tenantsLoading, setTenantsLoading] = useState(false);
  const [tenantsLoaded, setTenantsLoaded] = useState(false);
  const [tenantsError, setTenantsError] = useState('');
  const showTenantSetupLightbox = !isReadOnlyViewer
    && profileRole === 'owner'
    && tenantsLoaded
    && !tenantsLoading
    && !tenantsError
    && tenants.length === 0;

  useBodyScrollLock(showTenantSetupLightbox);

  useEffect(() => {
    if (!profileMspId && !tenantViewId) return;

    let isCancelled = false;

    async function fetchTenants() {
      setTenantsLoading(true);
      setTenantsLoaded(false);
      setTenantsError('');

      const { data, error } = await supabase
        .from('tenants')
        .select('id, name, display_name, msp_id')
        .eq(tenantViewId ? 'id' : 'msp_id', tenantViewId || profileMspId)
        .order('created_at', { ascending: true });

      if (isCancelled) return;

      if (error) {
        setTenants([]);
        setSelectedTenantId('');
        setTenantsError(isExternalViewer
          ? 'This external viewer link is unavailable.'
          : isReadOnlyPreview ? 'Unable to preview this tenant.' : 'Unable to load tenants.');
      } else {
        const tenantRecords = (data || []).map((tenant) => ({
          ...tenant,
          display_name: tenant.display_name?.trim() || tenant.name,
        }));
        setTenants(tenantRecords);
        setSelectedTenantId((currentTenantId) => (
          tenantViewId
            ? tenantRecords.some((tenant) => tenant.id === tenantViewId) ? tenantViewId : ''
            : tenantRecords.some((tenant) => tenant.id === currentTenantId)
              ? currentTenantId
              : tenantRecords[0]?.id || ''
        ));
        if (isReadOnlyViewer && tenantRecords.length === 0) {
          setTenantsError(isExternalViewer
            ? 'This external viewer link has expired or been revoked.'
            : 'Unable to preview this tenant.');
        }
      }
      setTenantsLoaded(true);
      setTenantsLoading(false);
    }

    fetchTenants();

    return () => {
      isCancelled = true;
    };
  }, [isExternalViewer, isReadOnlyPreview, isReadOnlyViewer, profileMspId, tenantViewId]);

  useEffect(() => {
    if (!profileMspId || isReadOnlyViewer) return;

    let isCancelled = false;

    async function fetchMspLogo() {
      const { data: logo, error } = await supabase
        .from('logos')
        .select('file_path')
        .eq('msp_id', profileMspId)
        .maybeSingle();

      if (isCancelled) return;
      if (error || !logo?.file_path) {
        setMspLogoUrl('');
        return;
      }

      const { data: signedLogo, error: signedUrlError } = await supabase.storage
        .from('logos')
        .createSignedUrl(logo.file_path, 60 * 60);

      if (!isCancelled) setMspLogoUrl(signedUrlError ? '' : signedLogo.signedUrl);
    }

    fetchMspLogo();
    return () => { isCancelled = true; };
  }, [isReadOnlyViewer, profileMspId]);

  useEffect(() => {
    if (!profileMspId || isReadOnlyViewer) return;

    let isCancelled = false;
    const fallbackName = user?.user_metadata?.display_name || user?.user_metadata?.msp_name || 'MSP';

    async function fetchMspDisplayName() {
      const { data, error } = await supabase
        .from('msps')
        .select('display_name, msp_name')
        .eq('id', profileMspId)
        .single();

      if (isCancelled) return;
      setMspDisplayName(error ? fallbackName : data?.display_name?.trim() || data?.msp_name || fallbackName);
    }

    fetchMspDisplayName();
    return () => { isCancelled = true; };
  }, [isReadOnlyViewer, profileMspId, user?.user_metadata?.display_name, user?.user_metadata?.msp_name]);

  const handleStrategyScoreChange = useCallback((strategyName, score, maturityLevel) => {
    setStrategyScores((tenantScores) => ({
      ...tenantScores,
      [selectedTenantId]: {
        ...tenantScores[selectedTenantId],
        [maturityLevel]: {
          ...tenantScores[selectedTenantId]?.[maturityLevel],
          [strategyName]: score,
        },
      },
    }));
  }, [selectedTenantId]);

  const handleNotificationStateChange = useCallback(() => {
    setNotificationRefreshKey((refreshKey) => refreshKey + 1);
  }, []);

  useEffect(() => {
    if (isReadOnlyViewer || !profileMspId || !user?.id) return undefined;

    const channel = supabase
      .channel(`dashboard-notifications:${profileMspId}`, { config: { private: true } })
      .on('broadcast', { event: 'notification_changed' }, ({ payload }) => {
        if (payload?.read_user_id && payload.read_user_id !== user.id) return;
        handleNotificationStateChange();
        if (!payload?.tenant_id || !payload?.control_id) return;
        const key = `${payload.tenant_id}:${payload.control_id}`;
        setLiveControlVersions((versions) => ({ ...versions, [key]: (versions[key] || 0) + 1 }));
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          handleNotificationStateChange();
          setLiveReconnectVersion((version) => version + 1);
        }
      });

    return () => { void supabase.removeChannel(channel); };
  }, [handleNotificationStateChange, isReadOnlyViewer, profileMspId, user?.id]);

  const tenantIdsKey = tenants.map((tenant) => tenant.id).join(',');
  const notificationScopeKey = JSON.stringify([
    isReadOnlyViewer,
    user?.id || '',
    profileMspId,
    tenantIdsKey,
  ]);
  const notificationQueryKey = JSON.stringify([notificationScopeKey, notificationRefreshKey]);

  useEffect(() => {
    if (isReadOnlyViewer || !user?.id || !tenantIdsKey) return undefined;

    let isCancelled = false;

    fetchTenantNotifications(tenantIdsKey.split(','), user.id)
      .then((notifications) => {
        if (!isCancelled) {
          setTenantNotificationsState({ scopeKey: notificationScopeKey, byTenant: notifications });
        }
      })
      .catch((error) => {
        console.error('Unable to load tenant notifications:', error);
      });

    return () => {
      isCancelled = true;
    };
  }, [isReadOnlyViewer, notificationQueryKey, notificationScopeKey, tenantIdsKey, user?.id]);

  const tenantNotifications = tenantNotificationsState.scopeKey === notificationScopeKey
    ? tenantNotificationsState.byTenant
    : {};
  const hasTenantNotifications = Object.values(tenantNotifications).some((statuses) => statuses.length > 0);

  const handleMaturityLevelSelect = useCallback((requestedLevel) => {
    if (requestedLevel === 1) {
      setActiveMaturityLevel(1);
      return;
    }

    const prerequisiteLevel = requestedLevel - 1;
    const prerequisiteScores = strategyScores[selectedTenantId]?.[prerequisiteLevel] || {};
    const isReady = strategyNames.every((strategyName) => prerequisiteScores[strategyName] === 100);

    if (isReady) setActiveMaturityLevel(requestedLevel);
    else setBlockedMaturityLevel(requestedLevel);
  }, [selectedTenantId, strategyScores]);

  const selectedTenant = tenants.find((tenant) => tenant.id === selectedTenantId);
  const selectedTenantDisplayName = selectedTenant?.display_name || selectedTenant?.name || '';
  const selectedTenantScores = strategyScores[selectedTenantId]?.[activeMaturityLevel] || {};
  const normalizedTenantSearch = tenantSearch.trim().toLowerCase();
  const visibleTenants = tenantsCollapsed
    ? tenants.filter((tenant) => tenant.id === selectedTenantId)
    : tenants.filter((tenant) => tenant.display_name.toLowerCase().includes(normalizedTenantSearch));

  useEffect(() => {
    const intervalId = window.setInterval(() => setLinkClock(Date.now()), 30_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (!canManageLinks || !selectedTenantId) return undefined;

    let isCancelled = false;

    async function fetchActiveMagicLink() {
      const { data, error } = await supabase
        .from('external_viewer_links')
        .select('id, tenant_id, recipient_email, created_at, expires_at, revoked_at, sender:profiles!external_viewer_links_created_by_fkey(full_name, email)')
        .eq('tenant_id', selectedTenantId)
        .eq('is_preview', false)
        .is('revoked_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (isCancelled) return;
      if (error) {
        console.error('Unable to load external viewer link:', error);
        setMagicLink(null);
        return;
      }
      setMagicLink(data ? { ...data, tenantName: selectedTenantDisplayName } : null);
    }

    fetchActiveMagicLink();
    return () => { isCancelled = true; };
  }, [canManageLinks, selectedTenantDisplayName, selectedTenantId]);

  const activeMagicLink = canManageLinks && magicLink
    && magicLink.tenant_id === selectedTenantId
    && !magicLink.revoked_at
    && new Date(magicLink.expires_at).getTime() > linkClock
    ? magicLink
    : null;

  async function handleSignOut() {
    if (!onSignOut || signingOut) return;

    setSigningOut(true);
    setSignOutError('');
    try {
      await onSignOut();
    } catch {
      setSignOutError('Sign out failed. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }

  function selectTenant(tenantId) {
    setSelectedTenantId(tenantId);
    setTenantSearch('');
    setTenantsCollapsed(true);
  }

  async function addTenant(tenantName, tenantAbn = null) {
    const trimmedName = tenantName.trim();
    const cleanAbn = tenantAbn?.replace(/[\s-]/g, '') || null;
    if (!trimmedName) {
      setTenantError('Enter a tenant name.');
      return;
    }
    if (cleanAbn && !/^\d{11}$/.test(cleanAbn)) {
      setTenantError('Enter a valid 11-digit ABN, or leave it blank.');
      return;
    }

    const existingTenant = tenants.find((tenant) => (
      tenant.name.toLowerCase() === trimmedName.toLowerCase()
    ));

    if (existingTenant) {
      selectTenant(existingTenant.id);
      setTenantError('A tenant with this name already exists.');
      return;
    }

    if (!profileMspId) {
      setTenantError('Unable to determine your MSP.');
      return;
    }

    const { data, error } = await supabase
      .from('tenants')
      .insert({ msp_id: profileMspId, name: trimmedName, display_name: trimmedName, abn: cleanAbn })
      .select('id, name, display_name')
      .single();

    if (error) {
      if (error.code === '42501') {
        setTenantError("Sorry, only admins can add a tenant.");
      } else if (error.code === '23505') {
        setTenantError('A tenant with this name already exists.');
      } else {
        setTenantError('Unable to add tenant.');
      }
      return;
    }

    const newTenant = {
      id: data.id,
      name: data.name,
      display_name: data.display_name?.trim() || data.name,
    };
    setTenants((currentTenants) => [...currentTenants, newTenant]);
    selectTenant(newTenant.id);
    setTenantError('');
    setTenantFormOpen(false);
  }

  async function renameTenant(tenantId, requestedDisplayName) {
    if (profileRole !== 'owner') {
      return { success: false, error: 'Only MSP owners can rename tenants.' };
    }

    const nextDisplayName = requestedDisplayName.trim();
    if (!tenantId || !profileMspId || !nextDisplayName) {
      return { success: false, error: 'Enter a display name.' };
    }

    const { data, error } = await supabase
      .from('tenants')
      .update({ display_name: nextDisplayName })
      .eq('id', tenantId)
      .eq('msp_id', profileMspId)
      .select('id, display_name')
      .maybeSingle();

    if (error) {
      return {
        success: false,
        error: error.code === '23505'
          ? 'A tenant with this display name already exists.'
          : 'Unable to rename this tenant.',
      };
    }
    if (!data) return { success: false, error: 'Tenant not found or you do not have permission.' };

    setTenants((currentTenants) => currentTenants.map((tenant) => (
      tenant.id === tenantId ? { ...tenant, display_name: data.display_name } : tenant
    )));
    return { success: true };
  }

  async function removeTenant(tenantId) {
    if (profileRole !== 'owner') {
      return { success: false, error: 'Only MSP owners can remove tenants.' };
    }
    if (!tenantId || !profileMspId) {
      return { success: false, error: 'Unable to identify this tenant.' };
    }

    const { data, error } = await supabase.functions.invoke('delete-tenant', {
      body: { tenant_id: tenantId },
    });

    let cleanupWarning = '';
    if (error) {
      let message = error.message || 'Unable to remove this tenant.';
      if (error.context?.json) {
        const details = await error.context.json().catch(() => null);
        message = details?.error || message;
        if (details?.tenant_deleted) cleanupWarning = message;
      }
      if (!cleanupWarning) return { success: false, error: message };
    }
    if (!cleanupWarning && !data?.ok) return { success: false, error: data?.error || 'Unable to remove this tenant.' };

    const remainingTenants = tenants.filter((tenant) => tenant.id !== tenantId);
    setTenants(remainingTenants);
    setSelectedTenantId((currentTenantId) => (
      currentTenantId === tenantId ? remainingTenants[0]?.id || '' : currentTenantId
    ));
    setStrategyScores((currentScores) => {
      const nextScores = { ...currentScores };
      delete nextScores[tenantId];
      return nextScores;
    });
    setTenantSearch('');
    setTenantsCollapsed(true);
    setTenantError('');
    if (remainingTenants.length === 0 && !cleanupWarning) setOrgSettingsOpen(false);
    return { success: true, warning: cleanupWarning };
  }

  async function sendMagicLink({ email, tenantId, expiresInHours }) {
    const tenant = tenants.find((item) => item.id === tenantId);
    if (!canManageLinks || !tenant || !profileMspId || !user?.id) {
      throw new Error('You are not allowed to share this tenant.');
    }

    if (!Number.isInteger(expiresInHours) || expiresInHours < 1 || expiresInHours > 720) {
      throw new Error('Choose a duration between 1 hour and 30 days.');
    }
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString();
    const { data: createdLink, error: createError } = await supabase
      .from('external_viewer_links')
      .insert({
        tenant_id: tenantId,
        msp_id: profileMspId,
        recipient_email: email,
        created_by: user.id,
        expires_at: expiresAt,
      })
      .select('id')
      .single();

    if (createError) throw new Error(createError.message || 'Unable to create the viewer link.');

    const redirectUrl = new URL('/', window.location.origin);
    redirectUrl.searchParams.set('external_viewer', createdLink.id);
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: redirectUrl.toString(),
        shouldCreateUser: true,
      },
    });

    if (sendError) {
      await supabase
        .from('external_viewer_links')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', createdLink.id);
      throw new Error(sendError.message || 'Supabase could not send the magic link.');
    }

    const revokedAt = new Date().toISOString();
    const { error: oldLinkError } = await supabase
      .from('external_viewer_links')
      .update({ revoked_at: revokedAt })
      .eq('tenant_id', tenantId)
      .neq('id', createdLink.id)
      .is('revoked_at', null);

    if (oldLinkError) console.error('Unable to revoke an older external viewer link:', oldLinkError);

    if (tenantId === selectedTenantId) {
      setMagicLink({
        id: createdLink.id,
        tenant_id: tenantId,
        tenantName: tenant.display_name,
        recipient_email: email,
        created_at: new Date().toISOString(),
        expires_at: expiresAt,
        revoked_at: null,
        sender: { full_name: profileName, email: user.email },
      });
    }
  }

  async function openExternalPreview(tenantId, sourceLinkId = '', expiresInHours = 1) {
    if (!canManageLinks || !profileMspId || !user?.id || !user.email) {
      setTenantError('You are not allowed to preview this tenant.');
      return;
    }

    const previewWindow = window.open('about:blank', '_blank');
    if (!previewWindow) {
      setTenantError('Allow pop-ups to open the external viewer preview.');
      return;
    }
    previewWindow.opener = null;

    try {
      if (sourceLinkId) {
        const previewUrl = new URL('/', window.location.origin);
        previewUrl.searchParams.set('external_viewer_preview', sourceLinkId);
        previewWindow.location.replace(previewUrl.toString());
        setTenantError('');
        return;
      }

      const { data: previewLink, error } = await supabase
        .from('external_viewer_links')
        .insert({
          tenant_id: tenantId,
          msp_id: profileMspId,
          recipient_email: user.email.trim().toLowerCase(),
          created_by: user.id,
          expires_at: new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString(),
          is_preview: true,
        })
        .select('id')
        .single();

      if (error) throw error;

      const previewUrl = new URL('/', window.location.origin);
      previewUrl.searchParams.set('external_viewer_preview', previewLink.id);
      previewWindow.location.replace(previewUrl.toString());
      setTenantError('');
    } catch (error) {
      previewWindow.close();
      setTenantError(error.message || 'Unable to open the external viewer preview.');
    }
  }

  async function revokeMagicLink(linkId) {
    const revokedAt = new Date().toISOString();
    const { error } = await supabase
      .from('external_viewer_links')
      .update({ revoked_at: revokedAt })
      .eq('id', linkId);

    if (error) throw new Error(error.message || 'Unable to revoke this link.');
    setMagicLink((currentLink) => currentLink?.id === linkId
      ? { ...currentLink, revoked_at: revokedAt }
      : currentLink);
  }

  async function renewMagicLink(linkId, durationHours) {
    const { data, error } = await supabase.rpc('renew_external_viewer_link_hours', {
      target_link_id: linkId,
      duration_hours: durationHours,
    });

    if (error) throw new Error(error.message || 'Unable to renew this link.');
    if (!data?.expires_at) throw new Error('Unable to verify the renewed expiry.');
    setMagicLink((currentLink) => currentLink?.id === linkId
      ? { ...currentLink, expires_at: data.expires_at }
      : currentLink);
  }

  return (
    <div className="msp-dashboard">
      <DashNavbar
        activeLevel={activeMaturityLevel}
        onLevelSelect={handleMaturityLevelSelect}
        mspName={isReadOnlyViewer ? 'Shared dashboard' : mspDisplayName || user?.user_metadata?.display_name || user?.user_metadata?.msp_name || 'MSP'}
        mspLogoUrl={mspLogoUrl}
        onOrgSettings={canManageLinks ? () => setOrgSettingsOpen(true) : undefined}
        onProfileEdit={isReadOnlyViewer ? undefined : () => setProfileSettingsOpen(true)}
        onSignOut={handleSignOut}
        signingOut={signingOut}
        signOutError={signOutError}
        userProfile={{
          name: isReadOnlyViewer ? user?.email || 'External viewer' : profileName || user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email || 'Admin',
          email: user?.email,
          role: profileRole || <>Loading<LoadingDots /></>
        }}
      />

      <main className={`msp-dashboard-main${tenantsCollapsed ? ' is-sidebar-collapsed' : ''}`} id="dashboard">
        <aside
          className={`msp-dashboard-tenants-panel${tenantsCollapsed ? ' is-collapsed' : ''}`}
          id="msp-dashboard-tenants-panel"
          aria-labelledby="msp-dashboard-tenants-title"
        >
          <div className="msp-dashboard-tenants-heading">
            <div className="msp-dashboard-tenants-heading-copy">
              <h1 className="msp-dashboard-tenants-title" id="msp-dashboard-tenants-title">
                Tenants
              </h1>
              <p className="msp-dashboard-tenants-count">{tenants.length} tenants</p>
            </div>
            <button
              className="msp-dashboard-sidebar-toggle"
              type="button"
              aria-label={tenantsCollapsed ? 'Open sidebar' : 'Close sidebar'}
              aria-expanded={!tenantsCollapsed}
              aria-controls="msp-dashboard-tenants-panel"
              onClick={() => setTenantsCollapsed((collapsed) => !collapsed)}
              data-tooltip={tenantsCollapsed ? 'Open sidebar' : 'Close sidebar'}
            >
              {hasTenantNotifications && <span className="msp-dashboard-sidebar-notification" aria-hidden="true" />}
              <svg viewBox="0 -960 960 960" aria-hidden="true" focusable="false">
                <path d={tenantsCollapsed
                  ? 'M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z'
                  : 'M560-240 320-480l240-240 56 56-184 184 184 184-56 56Z'} />
              </svg>
            </button>
          </div>

          {!tenantsCollapsed && (
            <div className="msp-dashboard-tenants-search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                id="msp-dashboard-tenants-search"
                type="search"
                value={tenantSearch}
                onChange={(event) => setTenantSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && tenantSearch) {
                    setTenantSearch('');
                  }
                }}
                placeholder="Search tenant"
                autoComplete="off"
              />
              {tenantSearch && (
                <svg
                  className="msp-dashboard-tenants-search-clear"
                  viewBox="0 0 24 24"
                  aria-label="Clear tenant search"
                  role="img"
                  onClick={() => setTenantSearch('')}
                >
                  <path d="M6 6 18 18M18 6 6 18" />
                </svg>
              )}
            </div>
          )}

          <div className="msp-dashboard-tenants-form">
                {!isReadOnlyViewer && (
              <>
                <button
                  className="msp-dashboard-tenants-add"
                  type="button"
                  onClick={() => {
                    setTenantError('');
                    setTenantFormOpen(true);
                  }}
                  aria-label="Add tenant"
                  title="Add tenant"
                >
                  <span className="msp-dashboard-tenants-add-label">Add tenant</span>
                  <span className="msp-dashboard-tenants-add-icon" aria-hidden="true">+</span>
                </button>
              </>
            )}
          </div>

          <nav className="msp-dashboard-tenants-list" aria-label="Tenants">
            {visibleTenants.map((tenant) => {
              const notificationTypes = tenantNotifications[tenant.id] || [];
              const notificationLabels = notificationTypes.map((type) => ({
                pending: 'Pending evidence',
                rejected: 'Rejected evidence',
                approved: 'Approved evidence',
                note: 'Unread admin note',
              })[type]);
              const accessibleName = notificationLabels.length
                ? `${tenant.display_name}, notifications: ${notificationLabels.join(', ')}`
                : tenant.display_name;

              return (
                <button
                  className={`msp-dashboard-tenants-item${selectedTenantId === tenant.id ? ' is-selected' : ''}`}
                  key={tenant.id}
                  type="button"
                  aria-current={selectedTenantId === tenant.id ? 'true' : undefined}
                  aria-label={accessibleName}
                  title={accessibleName}
                  onClick={() => selectTenant(tenant.id)}
                >
                  <span className="msp-dashboard-tenants-item-initial" aria-hidden="true">
                    {tenant.display_name.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="msp-dashboard-tenants-item-name">{tenant.display_name}</span>
                  {!tenantsCollapsed && notificationTypes.length > 0 && (
                    <span className="msp-dashboard-tenant-notifications" aria-hidden="true">
                      {notificationTypes.map((type) => (
                        <span className={`msp-dashboard-tenant-notification is-${type}`} key={type} />
                      ))}
                    </span>
                  )}
                </button>
              );
            })}
            {!tenantsCollapsed && tenantsLoading && (
              <p className="msp-dashboard-tenants-empty" role="status">Loading tenants<LoadingDots /></p>
            )}
            {!tenantsCollapsed && !tenantsLoading && tenantsError && (
              <p className="msp-dashboard-tenants-empty" role="alert">{tenantsError}</p>
            )}
            {!tenantsCollapsed && !tenantsLoading && !tenantsError && visibleTenants.length === 0 && (
              <p className="msp-dashboard-tenants-empty">{tenantSearch ? 'No tenant found.' : 'No tenants added yet.'}</p>
            )}
          </nav>
        </aside>

        <section className="msp-dashboard-workspace" aria-label="Compliance overview">
          {isReadOnlyViewer && !selectedTenantId ? (
            <p className="msp-dashboard-viewer-status" role="alert">
              {tenantsError || 'This external viewer link is unavailable.'}
            </p>
          ) : (
            <>
              <TopDashRow
                tenantName={selectedTenantDisplayName}
                scores={Object.values(selectedTenantScores).filter(Number.isFinite)}
                expectedScoreCount={strategyNames.length}
                activeMagicLink={activeMagicLink}
                onOpenMagicLink={() => setMagicLinkViewerOpen(true)}
              />

              <section className="msp-dashboard-strategies" aria-labelledby="msp-dashboard-strategies-title">
            <div className="msp-dashboard-strategies-heading">
              <div>
                <h2 className="msp-dashboard-strategies-title" id="msp-dashboard-strategies-title">
                  Strategies
                </h2>
              </div>
              <span className="msp-dashboard-strategies-count">8 strategies</span>
            </div>

            <div className="msp-dashboard-strategies-list">
              <StrategyRow
                key="strategy-1"
                strategyName="Patch Applications"
                maturityLevel={activeMaturityLevel}
                tenantId={selectedTenantId}
                mspId={profileMspId}
                userId={user?.id}
                reviewerRole={profileRole}
                onScoreChange={handleStrategyScoreChange}
                onNotificationStateChange={handleNotificationStateChange}
                liveControlVersions={liveControlVersions}
                liveReconnectVersion={liveReconnectVersion}
              />

              <StrategyRow
                key="strategy-2"
                strategyName="Patch Operating Systems"
                maturityLevel={activeMaturityLevel}
                tenantId={selectedTenantId}
                mspId={profileMspId}
                userId={user?.id}
                reviewerRole={profileRole}
                onScoreChange={handleStrategyScoreChange}
                onNotificationStateChange={handleNotificationStateChange}
                liveControlVersions={liveControlVersions}
                liveReconnectVersion={liveReconnectVersion}
              />

              <StrategyRow
                key="strategy-3"
                strategyName="Regular Backups"
                maturityLevel={activeMaturityLevel}
                tenantId={selectedTenantId}
                mspId={profileMspId}
                userId={user?.id}
                reviewerRole={profileRole}
                onScoreChange={handleStrategyScoreChange}
                onNotificationStateChange={handleNotificationStateChange}
                liveControlVersions={liveControlVersions}
                liveReconnectVersion={liveReconnectVersion}
              />

              <StrategyRow
                key="strategy-4"
                strategyName="Application Control"
                maturityLevel={activeMaturityLevel}
                tenantId={selectedTenantId}
                mspId={profileMspId}
                userId={user?.id}
                reviewerRole={profileRole}
                onScoreChange={handleStrategyScoreChange}
                onNotificationStateChange={handleNotificationStateChange}
                liveControlVersions={liveControlVersions}
                liveReconnectVersion={liveReconnectVersion}
              />

              <StrategyRow
                key="strategy-5"
                strategyName="Multi-Factor Authentication"
                maturityLevel={activeMaturityLevel}
                tenantId={selectedTenantId}
                mspId={profileMspId}
                userId={user?.id}
                reviewerRole={profileRole}
                onScoreChange={handleStrategyScoreChange}
                onNotificationStateChange={handleNotificationStateChange}
                liveControlVersions={liveControlVersions}
                liveReconnectVersion={liveReconnectVersion}
              />

              <StrategyRow
                key="strategy-6"
                strategyName="Restrict Administrative Privileges"
                maturityLevel={activeMaturityLevel}
                tenantId={selectedTenantId}
                mspId={profileMspId}
                userId={user?.id}
                reviewerRole={profileRole}
                onScoreChange={handleStrategyScoreChange}
                onNotificationStateChange={handleNotificationStateChange}
                liveControlVersions={liveControlVersions}
                liveReconnectVersion={liveReconnectVersion}
              />

              <StrategyRow
                key="strategy-7"
                strategyName="Restrict Microsoft Office Macros"
                maturityLevel={activeMaturityLevel}
                tenantId={selectedTenantId}
                mspId={profileMspId}
                userId={user?.id}
                reviewerRole={profileRole}
                onScoreChange={handleStrategyScoreChange}
                onNotificationStateChange={handleNotificationStateChange}
                liveControlVersions={liveControlVersions}
                liveReconnectVersion={liveReconnectVersion}
              />

              <StrategyRow
                key="strategy-8"
                strategyName="User Application Hardening"
                maturityLevel={activeMaturityLevel}
                tenantId={selectedTenantId}
                mspId={profileMspId}
                userId={user?.id}
                reviewerRole={profileRole}
                onScoreChange={handleStrategyScoreChange}
                onNotificationStateChange={handleNotificationStateChange}
                liveControlVersions={liveControlVersions}
                liveReconnectVersion={liveReconnectVersion}
              />
            </div>
              </section>
            </>
          )}
        </section>
      </main>

      <footer className="msp-dashboard-footer">
        <div className="msp-dashboard-footer-wrapper">
          <span className="msp-dashboard-footer-brand">Pathwise Systems</span>
          <span className="msp-dashboard-footer-copy">Essential Eight compliance Monitoring</span>
        </div>
      </footer>

      {tenantFormOpen && (
        <TenantAddingForm
          onClose={() => {
            setTenantFormOpen(false);
            setTenantError('');
          }}
          onSubmit={addTenant}
          error={tenantError}
          onClearError={() => setTenantError('')}
        />
      )}

      {blockedMaturityLevel && (
        <MaturityLevelGuard
          requiredLevel={blockedMaturityLevel}
          onClose={() => setBlockedMaturityLevel(null)}
        />
      )}

      {profileSettingsOpen && (
        <OwnerProfileSettingsDialog
          user={user}
          onClose={() => setProfileSettingsOpen(false)}
          onProfileSaved={({ fullName }) => setProfileName(fullName)}
        />
      )}

      {orgSettingsOpen && (
        <OrgSettings
          user={user}
          role={profileRole}
          mspId={profileMspId}
          mspName={mspDisplayName || user?.user_metadata?.display_name || user?.user_metadata?.msp_name || 'MSP'}
          displayName={mspDisplayName}
          onClose={() => setOrgSettingsOpen(false)}
          onDisplayNameUpdated={setMspDisplayName}
          onAddTenant={() => {
            setTenantError('');
            setTenantFormOpen(true);
          }}
          onLogoUpdated={setMspLogoUrl}
          tenants={tenants}
          selectedTenantId={selectedTenantId}
          onRenameTenant={renameTenant}
          onRemoveTenant={removeTenant}
          onCreateExternalLink={(tenantId) => {
            setSelectedTenantId(tenantId);
            setMagicLinkTenantId(tenantId);
            setOrgSettingsOpen(false);
            setMagicLinkSenderOpen(true);
          }}
          tenantsLoading={tenantsLoading}
          tenantsError={tenantsError}
        />
      )}

      {showTenantSetupLightbox && (
        <OnboardingLightbox
          onAddTenant={() => {
            setTenantError('');
            setTenantFormOpen(true);
          }}
        />
      )}

      {magicLinkSenderOpen && canManageLinks && (
        <MagicLinkSender
          tenants={tenants}
          activeTenantId={magicLinkTenantId || selectedTenantId}
          onCancel={() => setMagicLinkSenderOpen(false)}
          onSend={sendMagicLink}
          onPreview={openExternalPreview}
        />
      )}

      {magicLinkViewerOpen && magicLink && (
        <MagicLinkViewer
          link={magicLink}
          onClose={() => setMagicLinkViewerOpen(false)}
          onRevoke={revokeMagicLink}
          onPreview={openExternalPreview}
          onRenew={renewMagicLink}
        />
      )}
    </div>
  );
}