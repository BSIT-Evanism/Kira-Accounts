// Only the exact Request passed through logging can consume the lookup.
// Never reuse it for another request.
export function createSessionReader<T>(read: (headers: Headers) => Promise<T>) {
  const primed = new WeakMap<Request, Promise<T>>();
  function prime(request: Request) {
    const lookup = read(request.headers);
    primed.set(request, lookup);
    return lookup;
  }
  function get(request: Request) {
    const lookup = primed.get(request);
    primed.delete(request);
    return lookup ?? read(request.headers);
  }
  return { get, prime };
}

export type SessionReader<T> = ReturnType<typeof createSessionReader<T>>;
