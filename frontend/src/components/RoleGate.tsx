import { ReactNode } from 'react';
import { useWorkspace, WorkspaceAction } from '@/contexts/WorkspaceContext';

interface RoleGateProps {
  action: WorkspaceAction;
  children: ReactNode;
  fallback?: ReactNode;
}

export function RoleGate({ action, children, fallback = null }: RoleGateProps) {
  const { can } = useWorkspace();
  return can(action) ? <>{children}</> : <>{fallback}</>;
}
