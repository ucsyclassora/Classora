import type { AppError, AuthContext, Result } from '@/shared/contracts';
import type { FeedService } from './service';

export interface FeedRuntime {
  service: FeedService;
  /** Approved accounts only. */
  authContext(): Promise<Result<AuthContext, AppError>>;
}
