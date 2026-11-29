export function readCookie(headers: Pick<Headers, 'get'>, name: string): string | null {
  const values = (headers.get('cookie') || '')
    .split(';')
    .map((item) => item.trim())
    .filter((item) => item.startsWith(`${name}=`));
  if (values.length !== 1) return null;
  try {
    return decodeURIComponent(values[0].slice(name.length + 1));
  } catch {
    return null;
  }
}
