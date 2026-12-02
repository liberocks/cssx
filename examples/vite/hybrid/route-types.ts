import type { ComponentType, MouseEventHandler } from 'react';

/** Props shared by route modules rendered on the server and loaded in the browser. */
export interface RoutePageProps {
  /** Current browser path, including the selected stock or lazy widget route. */
  readonly pathname: string;
  /** Whether the client has hydrated and loaded browser-only route data. */
  readonly clientReady: boolean;
  /** Preserves client-side navigation for links handled by the hybrid fixture. */
  readonly onNavigate: MouseEventHandler<HTMLAnchorElement>;
}

/** A route page whose CSSX stylesheet follows its Vite JavaScript chunk. */
export type RoutePage = ComponentType<RoutePageProps>;
