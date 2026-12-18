import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import api from '@/utils/api';
import { Workspace, WorkspaceMember, WorkspaceRole } from '@/types';

interface WorkspaceContextValue {
  workspace: Workspace | null;
  workspaces: Workspace[];
  members: WorkspaceMember[];
  myRole: WorkspaceRole | null;
  loading: boolean;
  error: string | null;
  refreshWorkspace: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  can: (action: WorkspaceAction) => boolean;
}

export type WorkspaceAction =
  | 'workspace.delete' | 'workspace.billing'
  | 'member.invite' | 'member.remove' | 'member.role_change'
  | 'stream.create' | 'stream.edit' | 'stream.delete' | 'broadcast.manage'
  | 'stream.update_meta' | 'chat.moderate' | 'chat.alerts' | 'ad.trigger' | 'stage.produce'
  | 'analytics.view' | 'stream.view';

const ROLE_PERMISSIONS: Record<WorkspaceRole, WorkspaceAction[]> = {
  owner: [
    'workspace.delete', 'workspace.billing',
    'member.invite', 'member.remove', 'member.role_change',
    'stream.create', 'stream.edit', 'stream.delete', 'broadcast.manage',
    'stream.update_meta', 'chat.moderate', 'chat.alerts', 'ad.trigger', 'stage.produce',
    'analytics.view', 'stream.view',
  ],
  admin: [
    'member.invite', 'member.remove', 'member.role_change',
    'stream.create', 'stream.edit', 'stream.delete', 'broadcast.manage',
    'stream.update_meta', 'chat.moderate', 'chat.alerts', 'ad.trigger', 'stage.produce',
    'analytics.view', 'stream.view',
  ],
  editor: ['stream.create', 'stream.edit', 'broadcast.manage', 'stage.produce', 'stream.update_meta', 'analytics.view', 'stream.view'],
  producer: ['stage.produce', 'stream.update_meta', 'chat.alerts', 'analytics.view', 'stream.view'],
  moderator: ['stream.update_meta', 'chat.moderate', 'chat.alerts', 'ad.trigger', 'analytics.view', 'stream.view'],
  viewer: ['analytics.view', 'stream.view'],
};

const WorkspaceContext = createContext<WorkspaceContextValue>({
  workspace: null, workspaces: [], members: [], myRole: null,
  loading: true, error: null,
  refreshWorkspace: async () => {},
  refreshWorkspaces: async () => {},
  can: () => false,
});

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { workspaceSlug } = useParams<{ workspaceSlug: string }>();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [myRole, setMyRole] = useState<WorkspaceRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshWorkspaces = useCallback(async () => {
    try {
      const { data } = await api.get('/workspaces/mine');
      setWorkspaces(data);
    } catch {
      // silently ignore
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!workspaceSlug) return;
    setLoading(true);
    setError(null);
    try {
      const [wsRes, membersRes] = await Promise.all([
        api.get(`/workspaces/${workspaceSlug}`),
        api.get(`/workspaces/${workspaceSlug}/members`),
      ]);
      setWorkspace(wsRes.data);
      setMyRole(wsRes.data.role);
      setMembers(membersRes.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Failed to load workspace');
    } finally {
      setLoading(false);
    }
  }, [workspaceSlug]);

  useEffect(() => {
    refreshWorkspaces();
  }, [refreshWorkspaces]);

  useEffect(() => {
    if (workspaceSlug) {
      refreshWorkspace();
    } else {
      setLoading(false);
    }
  }, [workspaceSlug, refreshWorkspace]);

  const can = useCallback((action: WorkspaceAction): boolean => {
    if (!myRole) return false;
    return ROLE_PERMISSIONS[myRole]?.includes(action) ?? false;
  }, [myRole]);

  return (
    <WorkspaceContext.Provider value={{
      workspace, workspaces, members, myRole, loading, error,
      refreshWorkspace, refreshWorkspaces, can,
    }}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  return useContext(WorkspaceContext);
}
