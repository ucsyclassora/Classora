import type { AppError, AuthContext, Result } from '@/shared/contracts';
import type { ClassroomService } from './service';

export interface ClassroomRuntime {
  service: ClassroomService;
  /** Approved accounts only. */
  authContext(): Promise<Result<AuthContext, AppError>>;
}
