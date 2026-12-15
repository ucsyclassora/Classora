/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { createContext, useContext, type ReactNode } from 'react';
import type { Role } from '../contracts';

/** Who is signed in, as reported by GET /me. For showing and hiding UI only; the server enforces everything. */
export interface Viewer {
  userId: string;
  displayName: string;
  role: Role;
  permissions: readonly string[];
}

const ViewerContext = createContext<Viewer | null>(null);

export function ViewerProvider(props: { viewer: Viewer; children: ReactNode }) {
  return <ViewerContext.Provider value={props.viewer}>{props.children}</ViewerContext.Provider>;
}

/** `null` outside the authenticated layout (tests, public pages). */
export function useViewer(): Viewer | null {
  return useContext(ViewerContext);
}
