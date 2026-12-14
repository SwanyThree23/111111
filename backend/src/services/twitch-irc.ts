// Pure Twitch IRC helpers (no server imports, so they can be unit-tested)
export const TWITCH_CHANNEL_RE = /^[A-Za-z0-9_]{1,25}$/;

export interface ParsedChat { id: string; username: string; text: string; color?: string }

const unescapeTag = (v: string) =>
  v.replace(/\\(.)/g, (_, c: string) => (c === 's' ? ' ' : c === ':' ? ';' : c === 'n' ? '\n' : c === 'r' ? '\r' : c));

export function parseIrcLine(line: string): ParsedChat | null {
  let rest = line;
  const tags: Record<string, string> = {};
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    if (sp < 0) return null;
    for (const pair of rest.slice(1, sp).split(';')) {
      const eq = pair.indexOf('=');
      if (eq > 0) tags[pair.slice(0, eq)] = unescapeTag(pair.slice(eq + 1));
    }
    rest = rest.slice(sp + 1);
  }
  const m = /^:([^!\s]+)![^\s]* PRIVMSG #[^\s]+ :(.*)$/.exec(rest);
  if (!m) return null;
  return {
    id: tags['id'] || `${Date.now()}-${Math.random()}`,
    username: tags['display-name'] || m[1],
    text: m[2].slice(0, 500),
    color: tags['color'] || undefined,
  };
}

