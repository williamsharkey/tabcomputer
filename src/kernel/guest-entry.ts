// Keep the worker entry separate from its runtime. The URL of the entry
// includes a per-worker fragment for memory attribution. If another chunk
// imports the entry without that fragment, it runs a second time and sets
// up a second message handler. A dynamic import keeps shared dependencies
// out of the entry. Queue messages in order until the runtime is ready.
type Handler = (message: unknown) => void;
type Main = (on: (handler: Handler) => void, post: Handler) => void;

export function startGuest(runtime: Promise<Main>) {
  const post = self.postMessage.bind(self);
  let receive: Handler | undefined;
  const ready = runtime.then(main => main(handler => { receive = handler; }, m => post(m)));
  self.addEventListener('message', (e: MessageEvent) => {
    if (receive) receive(e.data);
    else void ready.then(() => receive?.(e.data));
  });
  void ready.catch(error => { setTimeout(() => { throw error; }, 0); });
}
