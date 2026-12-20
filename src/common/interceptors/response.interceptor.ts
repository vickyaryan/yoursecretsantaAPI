import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface StandardResponse<T> {
  success: boolean;
  message: string;
  data: T;
  meta: Record<string, unknown>;
}

@Injectable()
export class ResponseInterceptor<T>
  implements NestInterceptor<T, StandardResponse<T>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<StandardResponse<T>> {
    return next.handle().pipe(
      map((payload: unknown) => {
        if (
          payload &&
          typeof payload === 'object' &&
          'success' in payload &&
          'data' in payload
        ) {
          return payload as StandardResponse<T>;
        }
        if (
          payload &&
          typeof payload === 'object' &&
          'items' in payload &&
          'meta' in payload
        ) {
          const typed = payload as {
            items: T;
            meta: Record<string, unknown>;
            message?: string;
          };
          return {
            success: true,
            message: typed.message || 'Request successful',
            data: typed.items,
            meta: typed.meta,
          };
        }
        return {
          success: true,
          message: 'Request successful',
          data: payload as T,
          meta: {},
        };
      }),
    );
  }
}
