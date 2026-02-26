import { HttpInterceptorFn } from '@angular/common/http';

export const apiKeyInterceptor: HttpInterceptorFn = (req, next) => {
  const apiKey = localStorage.getItem('apiKey') || 'client-test-key-999';
  const cloned = req.clone({
    setHeaders: { 'X-API-Key': apiKey },
  });
  return next(cloned);
};
