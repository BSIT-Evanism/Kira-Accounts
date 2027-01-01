interface ResponseSet {
  headers: Record<string, string | number | string[] | undefined>;
}

/**
 * @elysiajs/node keeps only the last Set-Cookie of a returned Response once
 * any other header is set, as CORS always does. Cookies passed through
 * `set.headers` as a list all survive.
 */
export function keepEveryCookie(
  response: Response,
  set: ResponseSet
): Response {
  const cookies = response.headers.getSetCookie();
  if (cookies.length < 2) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  set.headers["set-cookie"] = cookies;
  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}
