import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  AuthUser,
  DataMode,
  LogoutResponse,
  SessionRecord,
} from '../types/memory';
import {
  AuthController,
  AuthStatus,
} from '../services/api/authController';
import { MemoryApi } from '../services/api/MemoryApi';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  authError: string | null;
  dataMode: DataMode;
  memoryApi: MemoryApi;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<LogoutResponse>;
  listSessions: () => Promise<SessionRecord[]>;
  revokeSession: (sessionId: string) => Promise<LogoutResponse>;
  refreshSession: () => Promise<AuthUser | null>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: React.ReactNode;
  controller?: AuthController;
}

export function AuthProvider({ children, controller: externalController }: AuthProviderProps) {
  const controller = useMemo(
    () => externalController ?? new AuthController(),
    [externalController]
  );

  const [snapshot, setSnapshot] = useState(() => controller.getSnapshot());

  useEffect(() => {
    setSnapshot(controller.getSnapshot());
    const unsubscribe = controller.subscribe(setSnapshot);
    if (controller.dataMode === 'api') {
      void controller.restoreSession();
    }
    return () => {
      unsubscribe();
      if (!externalController) {
        controller.dispose();
      }
    };
  }, [controller, externalController]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status: snapshot.status,
      user: snapshot.user,
      authError: snapshot.authError,
      dataMode: snapshot.dataMode,
      memoryApi: controller.memoryApi,
      login: (email, password) => controller.login(email, password),
      logout: () => controller.logout(),
      logoutAll: () => controller.logoutAll(),
      listSessions: () => controller.listSessions(),
      revokeSession: (sessionId) => controller.revokeSession(sessionId),
      refreshSession: () => controller.restoreSession(),
    }),
    [snapshot, controller]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
