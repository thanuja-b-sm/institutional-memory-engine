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
  configError: string | null;
  dataMode: DataMode | null;
  memoryApi: MemoryApi | null;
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
  const { controller, configError } = useMemo(() => {
    if (externalController) {
      return { controller: externalController, configError: null };
    }
    try {
      return { controller: new AuthController(), configError: null };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Invalid frontend environment configuration.';
      return { controller: null, configError: message };
    }
  }, [externalController]);

  const [snapshot, setSnapshot] = useState(() =>
    controller
      ? controller.getSnapshot()
      : {
          status: 'connection_error' as AuthStatus,
          user: null,
          authError: configError,
          dataMode: 'api' as DataMode,
        }
  );

  useEffect(() => {
    if (!controller) return;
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

  const value = useMemo<AuthContextValue>(() => {
    if (!controller) {
      const fail = () => Promise.reject(new Error(configError ?? 'Invalid configuration.'));
      return {
        status: 'connection_error',
        user: null,
        authError: configError,
        configError,
        dataMode: null,
        memoryApi: null,
        login: fail,
        logout: async () => {},
        logoutAll: fail,
        listSessions: fail,
        revokeSession: fail,
        refreshSession: async () => null,
      };
    }

    return {
      status: snapshot.status,
      user: snapshot.user,
      authError: snapshot.authError,
      configError: null,
      dataMode: snapshot.dataMode,
      memoryApi: controller.memoryApi,
      login: (email, password) => controller.login(email, password),
      logout: () => controller.logout(),
      logoutAll: () => controller.logoutAll(),
      listSessions: () => controller.listSessions(),
      revokeSession: (sessionId) => controller.revokeSession(sessionId),
      refreshSession: () => controller.restoreSession(),
    };
  }, [snapshot, controller, configError]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
