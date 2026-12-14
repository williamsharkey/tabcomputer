// A Node guest has no window. Its host passes the page's embedding state
// on each lease, independently of the guest's shell environment.
let workerEmbedded = false;
export function inheritEmbedding(embedded: boolean): void { workerEmbedded = embedded; }

export function isEmbedded(): boolean {
  if (typeof window === 'undefined') return workerEmbedded;
  try { return window.top != null && window.top !== window; }
  catch { return true; }
}
