'use client';

import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { useAuth, useUser } from '@clerk/nextjs';

export interface Campaign {
  id: string;
  name: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'partially_completed' | 'cancelled';
  sent_count: number;
  total_contacts: number;
  failed_count: number;
  created_at: string;
}

interface ActiveCampaignContextProps {
  activeCampaign: Campaign | null;
  refreshCampaigns: () => void;
  stopCampaign: (campaignId: string) => Promise<void>;
  isStopping: boolean;
}

const ActiveCampaignContext = createContext<ActiveCampaignContextProps | undefined>(undefined);

export function ActiveCampaignProvider({ children }: { children: ReactNode }) {
  const { getToken, isLoaded: authLoaded } = useAuth();
  const { user, isLoaded: userLoaded } = useUser();
  const [activeCampaign, setActiveCampaign] = useState<Campaign | null>(null);
  const [isStopping, setIsStopping] = useState(false);

  const fetchActiveCampaign = async () => {
    if (!authLoaded || !userLoaded || !user) return;
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch(`/api-backend/campaigns`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        // The API returns all campaigns for this user. Find the first running/queued one.
        const active = data.campaigns?.find((c: Campaign) => c.status === 'running' || c.status === 'queued') || null;
        setActiveCampaign(active);
      }
    } catch (err) {
      console.error('Failed to fetch active campaigns:', err);
    }
  };

  useEffect(() => {
    fetchActiveCampaign();
    const interval = setInterval(fetchActiveCampaign, 5000);
    return () => clearInterval(interval);
  }, [authLoaded, userLoaded, user, getToken]);

  const stopCampaign = async (campaignId: string) => {
    setIsStopping(true);
    try {
      const token = await getToken();
      const res = await fetch(`/api-backend/campaign/${campaignId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      
      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel campaign');
      }
      
      alert('Campaign successfully stopped');
      setActiveCampaign(null);
      await fetchActiveCampaign();
    } catch (err: any) {
      console.error('Error stopping campaign:', err);
      alert(err.message || 'Error stopping campaign');
    } finally {
      setIsStopping(false);
    }
  };

  return (
    <ActiveCampaignContext.Provider value={{
      activeCampaign,
      refreshCampaigns: fetchActiveCampaign,
      stopCampaign,
      isStopping
    }}>
      {children}
    </ActiveCampaignContext.Provider>
  );
}

export function useActiveCampaign() {
  const context = useContext(ActiveCampaignContext);
  if (context === undefined) {
    throw new Error('useActiveCampaign must be used within an ActiveCampaignProvider');
  }
  return context;
}
